import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { err, ok, type Result } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import type { PageServerPort, ServerLink } from '../wire/page-wire.types';
import type {
  PageAdmission,
  PageServerSocket,
  PageSocketsSpec,
} from './page-server.types';
import { PageSockets } from './page-sockets';

// Мост событий сокета к порту серверной половины: открытие — `connect` по
// токену из ворот, кадр — `receive` без ожидания предыдущего, закрытие —
// освобождение связи, в том числе пока `connect` ещё идёт. Кадр до связи —
// нарушение протокола, двоичный кадр — мусор. Сокет и хост — подделки.

const HELLO = JSON.stringify({
  kind: 'hello',
  context: {
    locale: 'ru-RU',
    timeZone: 'UTC',
    delegate: false,
    readOnly: false,
  },
});
const LATER = JSON.stringify({ kind: 'watch-refused', watch: 'w1' });

/** Сокет сервера: отправленные строки и код закрытия. */
class FakeSocket implements PageServerSocket {
  readonly sent: string[] = [];
  closed?: number;
  closes = 0;

  constructor(readonly data: PageAdmission) {}

  send(text: string): void {
    this.sent.push(text);
  }

  close(code?: number): void {
    this.closes += 1;
    this.closed = code;
  }
}

/**
 * Хост с управляемым `connect`: ответ — `accept`/`refuse`/`fail` по порядку
 * соединений. Каждый `receive` висит, пока тест его не завершит.
 */
class StubHost implements PageServerPort {
  readonly tokens: string[] = [];
  readonly received: string[] = [];
  readonly receiving: PromiseWithResolvers<void>[] = [];
  closes = 0;
  /** Задан — `link.close` бросает его. */
  closeError: Error | undefined;
  push: (text: string) => void = () => {};
  private readonly replies: PromiseWithResolvers<
    Result<ServerLink, 'refused'>
  >[] = [];
  private readonly link: ServerLink = {
    guest: false,
    receive: (raw) => {
      this.received.push(raw);
      const done = Promise.withResolvers<void>();
      this.receiving.push(done);
      return done.promise;
    },
    close: () => {
      this.closes += 1;
      if (this.closeError !== undefined) throw this.closeError;
    },
  };

  connect(
    token: string,
    push: (text: string) => void,
  ): Promise<Result<ServerLink, 'refused'>> {
    this.tokens.push(token);
    this.push = push;
    const reply = Promise.withResolvers<Result<ServerLink, 'refused'>>();
    this.replies.push(reply);
    return reply.promise;
  }

  accept(guest = false): void {
    this.replies.shift()?.resolve(ok({ ...this.link, guest }));
  }

  refuse(): void {
    this.replies.shift()?.resolve(err('refused'));
  }

  fail(error: Error): void {
    this.replies.shift()?.reject(error);
  }
}

/** Логгер, который сообщает о первой записи `error`. */
class ErrorLogger extends MemoryLogger {
  private readonly first = Promise.withResolvers<void>();
  readonly errored = this.first.promise;

  override error(...args: Parameters<MemoryLogger['error']>): void {
    super.error(...args);
    this.first.resolve();
  }
}

const bridge = () => {
  const host = new StubHost();
  const logger = new ErrorLogger();
  const sockets = new PageSockets({ host, logger });
  return { host, logger, sockets };
};

type Bridge = ReturnType<typeof bridge>;

/** Сокет со связью: `connect` хоста завершён `ok`. */
const connected = async (b: Pick<Bridge, 'host' | 'sockets'>, token = 't1') => {
  const socket = new FakeSocket({ token });
  const opening = b.sockets.open(socket);
  b.host.accept();
  await opening;
  return socket;
};

const levels = (logger: MemoryLogger, level: 'warn' | 'error') =>
  logger.records.filter((r) => r.level === level);

/** Разрешён ли промис к этому ходу цикла событий: `'ждёт'` — ещё нет. */
const settled = (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(
      () => 'разрешён',
      () => 'отклонён',
    ),
    new Promise<string>((resolve) => setImmediate(() => resolve('ждёт'))),
  ]);

describe('PageSockets.open', () => {
  test('connect получил токен из data; пуш хоста — и hello во время connect — уходит в сокет строкой', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });

    const opening = b.sockets.open(socket);
    b.host.push(HELLO);
    b.host.accept();
    await opening;
    b.host.push(LATER);

    expect(b.host.tokens).toEqual(['t1']);
    expect(socket.sent).toEqual([HELLO, LATER]);
    expect(socket.closed).toBeUndefined();
  });

  test('хост отказал — сокет закрыт кодом отказа 4403, ничего не отправлено', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });

    const opening = b.sockets.open(socket);
    b.host.refuse();
    await opening;

    expect(socket.closed).toBe(4403);
    expect(socket.sent).toEqual([]);
  });

  test('connect хоста отклонён — open не отклоняется, сокет закрыт, error без текста броска', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });

    const opening = b.sockets.open(socket);
    b.host.fail(new Error('страж-броска-хоста'));

    expect(
      await opening.then(
        () => 'разрешён',
        () => 'отклонён',
      ),
    ).toBe('разрешён');
    expect(socket.closes).toBe(1);
    expect(levels(b.logger, 'error')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('страж');
  });
});

describe('PageSockets.message', () => {
  test('кадры после связи — в receive в порядке прихода, второй начат, пока первый висит', async () => {
    const b = bridge();
    const socket = await connected(b);

    b.sockets.message(socket, 'первый');
    b.sockets.message(socket, 'второй');

    expect(b.host.received).toEqual(['первый', 'второй']);
    expect(b.host.receiving).toHaveLength(2);
  });

  test('кадр, пока connect не завершён, — закрытие кодом протокола 4400, один warn, receive не вызван, связь закрыта по завершении connect', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });
    const opening = b.sockets.open(socket);

    b.sockets.message(socket, 'рано');
    b.sockets.message(socket, 'ещё раньше hello');
    expect(b.host.closes).toBe(0);
    b.host.accept();
    await opening;

    expect(socket.closed).toBe(4400);
    expect(levels(b.logger, 'warn')).toHaveLength(1);
    expect(b.host.received).toEqual([]);
    expect(b.host.closes).toBe(1);
  });

  test('двоичный кадр — refused malformed, receive не вызван, соединение живо', async () => {
    const b = bridge();
    const socket = await connected(b);

    b.sockets.message(socket, new Uint8Array([1]));
    b.sockets.message(socket, 'текст');

    expect(socket.sent).toEqual(['{"kind":"refused","reason":"malformed"}']);
    expect(b.host.received).toEqual(['текст']);
    expect(socket.closes).toBe(0);
  });

  test('отклонённый receive — error без текста броска, промис не висит', async () => {
    const b = bridge();
    const socket = await connected(b);

    b.sockets.message(socket, 'кадр');
    b.host.receiving[0]?.reject(new Error('страж-броска-приёма'));
    await b.logger.errored;

    expect(levels(b.logger, 'error')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('страж');
  });
});

describe('PageSockets.close', () => {
  test('при живой связи — link.close один раз; повтор close и кадр после него — без действия', async () => {
    const b = bridge();
    const socket = await connected(b);

    await b.sockets.close(socket);
    await b.sockets.close(socket);
    b.sockets.message(socket, 'после закрытия');
    b.host.push(LATER);

    expect(b.host.closes).toBe(1);
    expect(b.host.received).toEqual([]);
    expect(socket.sent).toEqual([]);
    expect(socket.closes).toBe(0);
    expect(b.logger.records).toEqual([]);
  });

  test('пока connect висит, затем connect завершён ok — link.close вызван, пуш после закрытия в сокет не попал', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });
    const opening = b.sockets.open(socket);

    const closing = b.sockets.close(socket);
    b.host.push(HELLO);
    b.host.accept();
    await closing;
    await opening;
    b.host.push(LATER);

    expect(b.host.closes).toBe(1);
    expect(socket.sent).toEqual([]);
  });

  test('пока connect висит, затем хост отказал — промис разрешён, закрывать нечего', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });
    const opening = b.sockets.open(socket);

    const closing = b.sockets.close(socket);
    b.host.refuse();
    await closing;
    await opening;

    expect(b.host.closes).toBe(0);
    expect(socket.sent).toEqual([]);
  });

  test('сокет, которого мост не открывал, — без действия', async () => {
    const b = bridge();

    await b.sockets.close(new FakeSocket({ token: 't1' }));

    expect(b.host.closes).toBe(0);
  });
});

describe('PageSockets.stop', () => {
  test('сокет без начатого закрыт сразу кодом 1001, с висящим receive — после него, тогда и промис разрешён', async () => {
    const b = bridge();
    const idle = await connected(b, 't1');
    const busy = await connected(b, 't2');
    b.sockets.message(busy, 'кадр');

    const stopping = b.sockets.stop();

    expect(idle.closed).toBe(1001);
    expect(busy.closes).toBe(0);
    expect(await settled(stopping)).toBe('ждёт');

    b.host.push(LATER);
    b.host.receiving[0]?.resolve();

    expect(await settled(stopping)).toBe('разрешён');
    expect(busy.sent).toEqual([LATER]);
    expect(busy.closed).toBe(1001);
    expect(busy.closes).toBe(1);
    expect(idle.closes).toBe(1);
  });

  test('два receive в одном сокете — закрытие после второго', async () => {
    const b = bridge();
    const socket = await connected(b);
    b.sockets.message(socket, 'первый');
    b.sockets.message(socket, 'второй');

    const stopping = b.sockets.stop();
    b.host.receiving[0]?.resolve();

    expect(await settled(stopping)).toBe('ждёт');
    expect(socket.closes).toBe(0);

    b.host.receiving[1]?.resolve();

    expect(await settled(stopping)).toBe('разрешён');
    expect(socket.closed).toBe(1001);
    expect(socket.closes).toBe(1);
  });

  test('кадр после stop() — не в receive, без ответа и без лога', async () => {
    const b = bridge();
    const busy = await connected(b);
    b.sockets.message(busy, 'до остановки');

    const stopping = b.sockets.stop();
    b.sockets.message(busy, 'после остановки');
    b.sockets.message(busy, new Uint8Array([1]));

    expect(b.host.received).toEqual(['до остановки']);
    expect(busy.sent).toEqual([]);
    expect(b.logger.records).toEqual([]);

    b.host.receiving[0]?.resolve();
    await stopping;
  });

  test('пока сокет ждёт начатое, ping — pong; прочие кадры не исполняются, остановку ping не держит', async () => {
    const b = bridge();
    const busy = await connected(b);
    b.sockets.message(busy, 'вызов');

    const stopping = b.sockets.stop();
    b.sockets.message(busy, JSON.stringify({ kind: 'ping' }));
    b.sockets.message(busy, JSON.stringify({ kind: 'unwatch', watch: 'w1' }));
    b.sockets.message(busy, 'не JSON');

    expect(busy.sent).toEqual([JSON.stringify({ kind: 'pong' })]);
    expect(b.host.received).toEqual(['вызов']);
    expect(b.logger.records).toEqual([]);

    b.host.receiving[0]?.resolve();

    expect(await settled(stopping)).toBe('разрешён');
    b.sockets.message(busy, JSON.stringify({ kind: 'ping' }));
    expect(busy.sent).toHaveLength(1);
  });

  test.each([
    ['принял', (b: Bridge) => b.host.accept(), 1],
    ['отказал', (b: Bridge) => b.host.refuse(), 0],
  ] as const)(
    'connect ещё идёт, хост %s — stop() ждёт его, сокет закрыт 1001, а не 4403',
    async (_, answer, closes) => {
      const b = bridge();
      const socket = new FakeSocket({ token: 't1' });
      const opening = b.sockets.open(socket);

      const stopping = b.sockets.stop();

      expect(await settled(stopping)).toBe('ждёт');

      answer(b);

      expect(await settled(stopping)).toBe('разрешён');
      await opening;
      expect(socket.closed).toBe(1001);
      expect(socket.closes).toBe(1);
      expect(b.host.closes).toBe(closes);
    },
  );

  test('open после stop() — connect хоста не зван, сокет закрыт 1001', async () => {
    const b = bridge();
    const stopping = b.sockets.stop();
    const socket = new FakeSocket({ token: 't1' });

    await b.sockets.open(socket);
    await stopping;

    expect(b.host.tokens).toEqual([]);
    expect(socket.closed).toBe(1001);
  });

  test('клиент ушёл посреди receive — stop() всё равно ждёт его', async () => {
    const b = bridge();
    const socket = await connected(b);
    b.sockets.message(socket, 'кадр');
    await b.sockets.close(socket);

    const stopping = b.sockets.stop();

    expect(await settled(stopping)).toBe('ждёт');

    b.host.receiving[0]?.resolve();

    expect(await settled(stopping)).toBe('разрешён');
    expect(socket.closes).toBe(0);
  });

  test('receive отклонён во время остановки — stop() разрешается; повтор — тот же промис', async () => {
    const b = bridge();
    const socket = await connected(b);
    b.sockets.message(socket, 'кадр');

    const stopping = b.sockets.stop();
    const again = b.sockets.stop();
    b.host.receiving[0]?.reject(new Error('страж-броска-приёма'));

    expect(again).toBe(stopping);
    expect(await settled(stopping)).toBe('разрешён');
    expect(socket.closed).toBe(1001);
    expect(levels(b.logger, 'error')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('страж');
  });
});

describe('PageSockets — предел кадров сокета', () => {
  /** Мост с запасом `burst` и пополнением `perSecond` на подставных часах. */
  const limited = () => {
    const host = new StubHost();
    const logger = new ErrorLogger();
    const time = { now: 1_000 };
    const sockets = new PageSockets({
      host,
      logger,
      frames: { burst: 3, perSecond: 2 },
      clock: { now: () => time.now },
    });
    return { host, logger, sockets, time };
  };
  const send = (b: Bridge, socket: FakeSocket, count: number) => {
    for (let n = 0; n < count; n += 1) b.sockets.message(socket, `кадр ${n}`);
  };
  const PING = JSON.stringify({ kind: 'ping' });

  test('запас пропускается целиком, следующий кадр — закрытие кодом 4429, один warn; дальше кадры без действия', async () => {
    const b = limited();
    const socket = await connected(b);

    send(b, socket, 3);
    expect(socket.closes).toBe(0);
    send(b, socket, 5);

    expect(b.host.received).toHaveLength(3);
    expect(socket.closed).toBe(4429);
    expect(socket.closes).toBe(1);
    expect(levels(b.logger, 'warn')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('кадр 3');
  });

  test('запас пополняется по часам и не растёт выше предела', async () => {
    const b = limited();
    const socket = await connected(b);
    send(b, socket, 3);

    b.time.now += 500;
    send(b, socket, 1);
    b.time.now += 60_000;
    send(b, socket, 3);

    expect(socket.closes).toBe(0);
    send(b, socket, 1);
    expect(socket.closed).toBe(4429);
    expect(b.host.received).toHaveLength(7);
  });

  test('доля кадра копится: два прихода по четверти секунды дают один кадр', async () => {
    const b = limited();
    const socket = await connected(b);
    send(b, socket, 2);

    b.time.now += 250;
    send(b, socket, 1);
    b.time.now += 250;
    send(b, socket, 1);

    expect(socket.closes).toBe(0);
  });

  test('часы ушли назад — запас не убывает, пополнение — от нового времени', async () => {
    const b = limited();
    const socket = await connected(b);
    send(b, socket, 2);

    b.time.now -= 3_600_000;
    send(b, socket, 1);
    expect(socket.closes).toBe(0);

    b.time.now += 500;
    send(b, socket, 1);
    expect(socket.closes).toBe(0);
  });

  test('ping и двоичный кадр считаются', async () => {
    const b = limited();
    const socket = await connected(b);

    b.sockets.message(socket, PING);
    b.sockets.message(socket, new Uint8Array([1]));
    b.sockets.message(socket, new Uint8Array([1]));
    b.sockets.message(socket, new Uint8Array([1]));

    expect(socket.closed).toBe(4429);
    expect(b.host.received).toEqual([PING]);
    expect(socket.sent).toHaveLength(2);
  });

  test('во время остановки кадры тоже считаются; закрытие одно', async () => {
    const b = limited();
    const socket = await connected(b);
    b.sockets.message(socket, 'вызов');
    const stopping = b.sockets.stop();

    for (let n = 0; n < 5; n += 1) b.sockets.message(socket, PING);

    expect(socket.closed).toBe(4429);
    expect(socket.sent).toHaveLength(2);
    b.host.receiving[0]?.resolve();
    await stopping;
    expect(socket.closes).toBe(1);
  });

  test('после закрытия по пределу связь освобождает close сокета; начатое дожидается stop()', async () => {
    const b = limited();
    const socket = await connected(b);
    send(b, socket, 4);

    await b.sockets.close(socket);
    const stopping = b.sockets.stop();

    expect(b.host.closes).toBe(1);
    expect(await settled(stopping)).toBe('ждёт');
    for (const call of b.host.receiving) call.resolve();
    expect(await settled(stopping)).toBe('разрешён');
  });

  test('предел — на сокет: сосед жив', async () => {
    const b = limited();
    const noisy = await connected(b, 't1');
    const quiet = await connected(b, 't2');

    send(b, noisy, 4);
    send(b, quiet, 3);

    expect(noisy.closed).toBe(4429);
    expect(quiet.closes).toBe(0);
  });

  test('без настройки — запас 600 кадров, пополнение 100 в секунду', async () => {
    const host = new StubHost();
    const logger = new ErrorLogger();
    const time = { now: 0 };
    const sockets = new PageSockets({
      host,
      logger,
      clock: { now: () => time.now },
    });
    const b = { host, logger, sockets };
    const socket = await connected(b);

    send(b, socket, 600);
    time.now += 1_000;
    send(b, socket, 100);
    expect(socket.closes).toBe(0);
    send(b, socket, 1);

    expect(socket.closed).toBe(4429);
  });

  test.each([
    { burst: 0, perSecond: 1 },
    { burst: 1.5, perSecond: 1 },
    { burst: Number.POSITIVE_INFINITY, perSecond: 1 },
    { burst: 1, perSecond: 0 },
    { burst: 1, perSecond: -1 },
    { burst: 1, perSecond: Number.NaN },
    { burst: 1, perSecond: Number.POSITIVE_INFINITY },
  ])('негодный предел %o — бросок сборки', (frames) => {
    const spec = { host: new StubHost(), logger: new MemoryLogger(), frames };

    expect(() => new PageSockets(spec)).toThrow('PageSockets: предел кадров');
  });
});

describe('PageSockets — цена кадра по размеру', () => {
  const sized = (frames = { burst: 3, perSecond: 2 }) => {
    const host = new StubHost();
    const logger = new ErrorLogger();
    const time = { now: 1_000 };
    const sockets = new PageSockets({
      host,
      logger,
      frames,
      clock: { now: () => time.now },
    });
    return { host, logger, sockets, time };
  };

  for (const [name, frame, cost] of [
    ['1023 знака', 'x'.repeat(1023), 1],
    ['1024 знака', 'x'.repeat(1024), 2],
    ['двоичный 2048 байт', new Uint8Array(2048), 3],
  ] as const) {
    test(`${name} — цена ${cost}`, async () => {
      const b = sized();
      const socket = await connected(b);

      b.sockets.message(socket, frame);
      for (let n = cost; n < 3; n += 1) b.sockets.message(socket, 'x');
      expect(socket.closed).toBeUndefined();
      b.sockets.message(socket, 'x');
      expect(socket.closed).toBe(4429);
    });
  }

  test('самый длинный вход с запаса по умолчанию: девять подряд проходят, десятый — нет', async () => {
    const b = bridge();
    const socket = await connected(b);
    const longest = 'x'.repeat(65_536);

    for (let n = 0; n < 9; n += 1) b.sockets.message(socket, longest);
    expect(b.host.received).toHaveLength(9);
    expect(socket.closes).toBe(0);
    b.sockets.message(socket, longest);
    expect(socket.closed).toBe(4429);
  });
});

describe('PageSockets — без переданных часов', () => {
  afterEach(() => {
    setSystemTime();
  });

  test('запас пополняется часами среды и не быстрее perSecond', async () => {
    setSystemTime(new Date(1_000_000));
    const host = new StubHost();
    const sockets = new PageSockets({
      host,
      logger: new ErrorLogger(),
      frames: { burst: 2, perSecond: 2 },
    });
    const socket = await connected({ host, sockets });
    sockets.message(socket, 'а');
    sockets.message(socket, 'б');

    setSystemTime(new Date(1_000_500));
    sockets.message(socket, 'в');
    expect(socket.closes).toBe(0);
    setSystemTime(new Date(1_000_999));
    sockets.message(socket, 'г');
    expect(socket.closed).toBe(4429);
  });
});

describe('PageSockets — link.close бросает', () => {
  test('в close — не отклоняется, одна error без текста броска', async () => {
    const b = bridge();
    const socket = await connected(b);
    b.host.closeError = new Error('страж-освобождения');

    expect(await settled(b.sockets.close(socket))).toBe('разрешён');
    expect(levels(b.logger, 'error')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('страж');
  });

  test('в connect после закрытия — open и close не отклоняются, одна error без текста броска', async () => {
    const b = bridge();
    const socket = new FakeSocket({ token: 't1' });
    const opening = b.sockets.open(socket);
    const closing = b.sockets.close(socket);
    b.host.closeError = new Error('страж-освобождения');

    b.host.accept();

    expect(await settled(opening)).toBe('разрешён');
    expect(await settled(closing)).toBe('разрешён');
    expect(levels(b.logger, 'error')).toHaveLength(1);
    expect(JSON.stringify(b.logger.records)).not.toContain('страж');
  });
});

describe('PageSockets — лог', () => {
  test('в логе нет токена и содержимого кадров', async () => {
    const b = bridge();
    const guardToken = 'страж-пропуска';
    const guardFrame = 'страж-кадра';
    const early = new FakeSocket({ token: guardToken });
    const opening = b.sockets.open(early);
    b.sockets.message(early, guardFrame);
    b.host.refuse();
    await opening;
    const socket = await connected(b, guardToken);

    b.sockets.message(socket, new TextEncoder().encode(guardFrame));
    b.sockets.message(socket, guardFrame);
    b.host.receiving[0]?.reject(new Error(guardFrame));
    await b.logger.errored;

    expect(levels(b.logger, 'warn')).not.toEqual([]);
    const text = JSON.stringify(b.logger.records);
    expect(text).not.toContain(guardToken);
    expect(text).not.toContain(guardFrame);
  });
});

describe('PageSockets — предел кадров гостя', () => {
  const built = (frames?: PageSocketsSpec['frames']) => {
    const host = new StubHost();
    const logger = new ErrorLogger();
    const time = { now: 1_000 };
    const sockets = new PageSockets({
      host,
      logger,
      clock: { now: () => time.now },
      ...(frames === undefined ? {} : { frames }),
    });
    return { host, logger, sockets, time };
  };
  type Built = ReturnType<typeof built>;

  /** Сокет со связью гостя или вошедшего. */
  const joined = async (b: Built, guest: boolean) => {
    const socket = new FakeSocket({ token: 't1' });
    const opening = b.sockets.open(socket);
    b.host.accept(guest);
    await opening;
    return socket;
  };

  /** Сколько коротких кадров прошло до первого отказа. */
  const passes = (b: Built, socket: FakeSocket) => {
    const before = b.host.received.length;
    for (let n = 0; n < 2_000 && socket.closes === 0; n += 1) {
      b.sockets.message(socket, 'кадр');
    }
    return b.host.received.length - before;
  };

  test('без frames: гостю 200 разом и 20 в секунду, вошедшему — 600 и 100', async () => {
    const guest = built();
    expect(passes(guest, await joined(guest, true))).toBe(200);
    const user = built();
    expect(passes(user, await joined(user, false))).toBe(600);
  });

  test('frames.guest — запас и пополнение гостя; вошедшему — общие', async () => {
    const frames = {
      burst: 10,
      perSecond: 8,
      guest: { burst: 4, perSecond: 2 },
    };
    const guest = built(frames);
    expect(passes(guest, await joined(guest, true))).toBe(4);
    const user = built(frames);
    expect(passes(user, await joined(user, false))).toBe(10);
  });

  test.each([
    { burst: 3, perSecond: 200, guest: 3, after: 20 },
    { burst: 1_000, perSecond: 5, guest: 200, after: 5 },
  ])(
    'общий $burst и $perSecond без guest — гостю меньшее по каждому полю',
    async ({ burst, perSecond, guest, after }) => {
      const first = built({ burst, perSecond });
      const socket = await joined(first, true);
      expect(passes(first, socket)).toBe(guest);

      const again = built({ burst, perSecond });
      const drained = await joined(again, true);
      for (let n = 0; n < guest; n += 1) again.sockets.message(drained, 'x');
      again.time.now += 1_000;
      expect(passes(again, drained)).toBe(Math.min(after, guest));
    },
  );

  test('пополнение гостя — его perSecond и не выше его burst', async () => {
    const frames = {
      burst: 100,
      perSecond: 100,
      guest: { burst: 5, perSecond: 2 },
    };
    const slow = built(frames);
    const socket = await joined(slow, true);
    for (let n = 0; n < 5; n += 1) slow.sockets.message(socket, 'x');
    slow.time.now += 1_000;
    expect(passes(slow, socket)).toBe(2);

    const idle = built(frames);
    const rested = await joined(idle, true);
    idle.time.now += 60_000;
    expect(passes(idle, rested)).toBe(5);
  });

  test.each([
    { burst: 0, perSecond: 1 },
    { burst: 1.5, perSecond: 1 },
    { burst: 1, perSecond: 0 },
    { burst: 1, perSecond: Number.NaN },
  ])('негодный guest %o — бросок сборки', (guest) => {
    expect(() => built({ burst: 10, perSecond: 10, guest })).toThrow(
      'PageSockets: предел кадров гостя',
    );
  });
});
