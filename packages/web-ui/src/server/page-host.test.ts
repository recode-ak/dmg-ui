import { beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import {
  CoreErrors,
  DelegateCaller,
  err,
  GuestCaller,
  ok,
  type SerializedResult,
  Trace,
  UserCaller,
} from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  ExampleApp,
  type ExampleUser,
  TaskEvents,
} from 'dmg-core/testing/example';
import { type AnyUiAppDef, type Place, UiAppDef } from 'dmg-ui';
import {
  CARD_ID,
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  TASK_A,
  TaskListScreenDef,
} from 'dmg-ui/example';
import {
  ApiAppDispatch,
  type DeliveredNotification,
  type PersonPlaces,
  type RecipientCallers,
  UiServer,
} from 'dmg-ui/server';
import { exampleUser, oplogRecords, T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { PULSE } from '../client/page-pulse.const';
import { PAGE_CHANNEL } from '../page-channel.const';
import type { ServerMessage as ServerMsg } from '../wire/page-messages.types';
import { MAX_CLIENT_TEXT, MAX_SERVER_TEXT } from '../wire/page-wire.const';
import type { ServerLink } from '../wire/page-wire.types';
import { PageHost } from './page-host';
import {
  CALL_LIMIT,
  CONNECTION_LIMIT,
  HOST_LOGS,
  WATCH_LIMIT,
} from './page-server.const';

// Серверная половина страничного канала на настоящем `UiServer`: соединение
// по токену, `hello` с контекстом рендера из места личности, `call`/`watch`/
// `unwatch`, мусор — `refused` без броска, доставка уведомлений без `trace`
// и `recipient`. Клиент — тест: строки JSON в `link.receive`, строки сервера —
// в `push`.

const A = testUuid(1);
const B = testUuid(2);
const LIST = { screen: 'exampleUi/todo/taskList', params: { page: 0 } };
const ASSIGNED = { screen: 'exampleUi/todo/assignedTasks', params: {} };
const TOKENS = new Map([
  ['tA', A],
  ['tB', B],
]);
/** Место личностей: у A и B — разное, чтобы видеть, чьё место в `hello`. */
const PLACES = new Map<string, Place>([
  [A, { locale: 'kk-KZ', timeZone: 'Asia/Almaty' }],
  [B, { locale: 'ru-RU', timeZone: 'Asia/Oral' }],
]);
const tmp = useTempDir('dmg-ui-page-host-');

type Session = ReturnType<UiServer<ExampleUser>['session']>;

type WorldSpec = {
  readonly callers?: RecipientCallers<ExampleUser>;
  readonly tokens?: (token: string) => Promise<string | undefined>;
  readonly places?: PersonPlaces;
  readonly guestCalls?: number;
  onSession?: (session: Session) => void;
  guests?: number;
  /** Приложение страниц и сервера; по умолчанию — учебное. */
  readonly app?: AnyUiAppDef;
};

/** Порт места по `PLACES` с журналом запросов `(uuid, trace)`. */
class JournalPlaces implements PersonPlaces {
  readonly asked: { readonly uuid: string; readonly trace: Trace }[] = [];

  async place(uuid: string, trace: Trace): Promise<Place> {
    this.asked.push({ uuid, trace });
    const place = PLACES.get(uuid);
    if (place === undefined) throw new Error(`места для ${uuid} нет`);
    return place;
  }
}

const world = (spec: WorldSpec = {}) => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const context = { bus, logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const app = spec.app ?? ExamplePagesUiAppDef;
  const server = new UiServer({
    set: ExampleUiSetDef,
    app,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const { onSession } = spec;
  if (onSession !== undefined) {
    const session = server.session.bind(server);
    spyOn(server, 'session').mockImplementation((source) => {
      const opened = session(source);
      onSession(opened);
      return opened;
    });
  }
  const places = new JournalPlaces();
  const host = new PageHost({
    app,
    server,
    tokens: spec.tokens ?? (async (token) => TOKENS.get(token)),
    callers: spec.callers ?? example.callers,
    places: spec.places ?? places,
    logger,
    ...(spec.guests === undefined ? {} : { guests: spec.guests }),
    ...(spec.guestCalls === undefined ? {} : { guestCalls: spec.guestCalls }),
  });
  return { bus, logger, host, places };
};

type World = ReturnType<typeof world>;

/** Строки сервера одного соединения по порядку — разобранными. */
class Pushed {
  readonly messages: ServerMsg[] = [];

  readonly push = (text: string): void => {
    this.messages.push(JSON.parse(text));
  };

  of(kind: ServerMsg['kind']): ServerMsg[] {
    return this.messages.filter((m) => m.kind === kind);
  }
}

const open = async (w: World, token: string) => {
  const pushed = new Pushed();
  const res = await w.host.connect(token, pushed.push);
  if (!res.ok) throw new Error(`connect(${token}): ожидалось соединение`);
  return { pushed, link: res.value };
};

const send = (link: ServerLink, message: unknown) =>
  link.receive(JSON.stringify(message));

const callOf = (id: string, uc: string, input: unknown, requestId: string) => ({
  kind: 'call',
  id,
  call: { module: 'todo', uc, input, requestId },
});

const records = (op: string) =>
  oplogRecords(tmp().path).filter((r) => r.op === op);

const assignedFor = (recipient: string, eventId: string) =>
  ({
    notification: 'exampleUi/todo/taskAssigned',
    recipient,
    data: { title: 'Сыр' },
    links: [ASSIGNED],
    actions: [],
    cause: { event: TaskEvents.assigned.name, eventId },
    trace: Trace.fromEvent({
      eventId,
      correlationId: 'r-assign',
    }).toJSON(),
  }) satisfies DeliveredNotification;

describe('PageHost.connect — токен и hello', () => {
  test.each([
    ['неизвестный токен', 'чужой'],
    ['пустой токен', ''],
    ['токен длиннее 256 символов', 'x'.repeat(257)],
  ])('%s — err refused, соединения нет', async (_name, token) => {
    const w = world();
    const pushed = new Pushed();

    const res = await w.host.connect(token, pushed.push);

    expect(res).toEqual({ ok: false, error: 'refused' });
    expect(pushed.messages).toEqual([]);
  });

  test('известный токен — hello первым и один раз; место — из PersonPlaces по uuid токена, без заместителя', async () => {
    const w = world();

    const { pushed } = await open(w, 'tA');

    expect(pushed.messages).toStrictEqual([
      {
        kind: 'hello',
        context: {
          locale: 'kk-KZ',
          timeZone: 'Asia/Almaty',
          delegate: false,
          readOnly: false,
        },
      },
    ]);
    expect(w.places.asked.map((a) => a.uuid)).toEqual([A]);
    expect(w.places.asked[0]?.trace.channel).toStrictEqual({
      name: PAGE_CHANNEL,
    });
  });

  test('у B — своё место', async () => {
    const w = world();

    const { pushed } = await open(w, 'tB');

    expect(pushed.messages[0]).toMatchObject({
      kind: 'hello',
      context: { locale: 'ru-RU', timeZone: 'Asia/Oral' },
    });
    expect(w.places.asked.map((a) => a.uuid)).toEqual([B]);
  });

  test('заместитель — место того, кто работает (uuid токена), а не замещаемого', async () => {
    const w = world({
      callers: {
        resolve: async () =>
          ok(new DelegateCaller(exampleUser(B), exampleUser(A), 'd-1')),
      },
    });

    const { pushed } = await open(w, 'tA');

    expect(pushed.messages[0]).toMatchObject({
      kind: 'hello',
      context: { locale: 'kk-KZ', timeZone: 'Asia/Almaty', delegate: true },
    });
    expect(w.places.asked.map((a) => a.uuid)).toEqual([A]);
  });

  test.each([
    [
      'places бросил',
      {
        places: {
          place: async () => {
            throw new Error('страж-броска-порта');
          },
        },
      },
    ],
    [
      'tokens бросил',
      {
        tokens: async () => {
          throw new Error('страж-броска-порта');
        },
      },
    ],
  ] satisfies [string, WorldSpec][])(
    '%s — refused, error фиксированным текстом, соединения нет',
    async (_name, spec) => {
      const w = world(spec);
      const pushed = new Pushed();

      const res = await w.host.connect('tA', pushed.push);

      expect(res).toEqual({ ok: false, error: 'refused' });
      expect(pushed.messages).toEqual([]);
      expect(w.host.delivery.connections(A)).toBe(0);
      expect(w.logger.records.filter((r) => r.level === 'error')).toMatchObject(
        [{ source: PAGE_CHANNEL }],
      );
      expect(JSON.stringify(w.logger.records)).not.toContain('страж');
    },
  );

  test('callers.resolve бросил — refused, один error текстом сбоя порта, соединения нет', async () => {
    const w = world({
      callers: {
        resolve: async () => {
          throw new Error('страж-броска-вызывающего');
        },
      },
    });
    const pushed = new Pushed();

    const res = await w.host.connect('tA', pushed.push);

    expect(res).toEqual({ ok: false, error: 'refused' });
    expect(pushed.messages).toEqual([]);
    expect(w.host.delivery.connections(A)).toBe(0);
    expect(w.logger.records.filter((r) => r.level === 'error')).toMatchObject([
      { source: PAGE_CHANNEL, message: HOST_LOGS.context },
    ]);
    expect(JSON.stringify(w.logger.records)).not.toContain('страж');
  });

  test('заместитель только на чтение — признаки в hello, а команда всё равно отказана сервером', async () => {
    const w = world({
      callers: {
        resolve: async () =>
          ok(new DelegateCaller(exampleUser(A), exampleUser(B), 'd-1', true)),
      },
    });
    const { pushed, link } = await open(w, 'tA');

    await send(link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));

    expect(pushed.messages[0]).toMatchObject({
      kind: 'hello',
      context: { delegate: true, readOnly: true },
    });
    expect(pushed.of('result')).toMatchObject([
      { id: 'c1', result: { ok: false } },
    ]);
  });
});

/** Пропуска `g1`…`g9` — гости: у каждого свой `uuid`, субъекта у вызывающего нет. */
const guestWorld = (
  guests: number,
  guest: RecipientCallers<ExampleUser>['resolve'] = async () =>
    ok(new GuestCaller<ExampleUser>()),
  extra: {
    readonly guestCalls?: number;
    readonly onSession?: (session: Session) => void;
  } = {},
) =>
  world({
    guests,
    ...extra,
    tokens: async (token) =>
      token.startsWith('g')
        ? testUuid(100 + Number(token[1]))
        : TOKENS.get(token),
    callers: {
      resolve: async (uuid, trace) =>
        uuid === A ? ok(new UserCaller(exampleUser(A))) : guest(uuid, trace),
    },
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
  });

const connected = async (w: World, token: string) =>
  (await w.host.connect(token, new Pushed().push)).ok;

const warns = (w: World) => w.logger.records.filter((r) => r.level === 'warn');

describe('PageHost — предел гостей (D-UI-237)', () => {
  test('гость сверх предела — refused и ничего клиенту; вошедший проходит и без subjectToWire', async () => {
    const w = guestWorld(2);
    await open(w, 'g1');
    await open(w, 'g2');
    const extra = new Pushed();

    const refused = await w.host.connect('g3', extra.push);
    await w.host.connect('g4', new Pushed().push);

    expect(refused).toEqual({ ok: false, error: 'refused' });
    expect(extra.messages).toEqual([]);
    expect(await connected(w, 'tA')).toBe(true);
    expect(warns(w)).toEqual([
      expect.objectContaining({
        source: PAGE_CHANNEL,
        message: HOST_LOGS.guests,
      }),
    ]);
  });

  test('связь помечена гостевой по субъекту вызывающего — и после close', async () => {
    const w = guestWorld(2);

    const guest = await open(w, 'g1');
    const user = await open(w, 'tA');
    guest.link.close();

    expect([guest.link.guest, user.link.guest]).toEqual([true, false]);
  });

  test('close освобождает место; после этого новое переполнение — снова warn', async () => {
    const w = guestWorld(1);
    const { link } = await open(w, 'g1');
    await connected(w, 'g2');

    link.close();
    const again = await connected(w, 'g2');
    await connected(w, 'g3');

    expect(again).toBe(true);
    expect(warns(w)).toHaveLength(2);
  });

  test('повторный close освобождает одно место', async () => {
    const w = guestWorld(2);
    const { link } = await open(w, 'g1');
    await open(w, 'g2');

    link.close();
    link.close();

    expect(await connected(w, 'g3')).toBe(true);
    expect(await connected(w, 'g4')).toBe(false);
  });

  test('вызывающий не разрешён (err) — в пределе гостей', async () => {
    const w = guestWorld(1, async () =>
      err(CoreErrors.UNAUTHORIZED.make({ callerKind: 'guest' })),
    );
    await open(w, 'g1');

    expect(await connected(w, 'g2')).toBe(false);
  });

  test('два соединения разом за последнее место — проходит одно', async () => {
    const w = guestWorld(1);

    const both = await Promise.all([connected(w, 'g1'), connected(w, 'g2')]);

    expect(both.filter(Boolean)).toHaveLength(1);
  });

  test.each([
    ['отрицательный', -1],
    ['дробный', 1.5],
    ['не число', Number.NaN],
  ])('предел %s — бросок сборки', (_name, guests) => {
    expect(() => guestWorld(guests)).toThrow('PageHost');
  });
});

describe('PageConnection — call', () => {
  test('объявленный UC исполняется от личности токена; след — запрос с requestId клиента', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await send(link, callOf('c1', 'listTasks', {}, 'r-1'));

    expect(pushed.of('result')).toStrictEqual([
      { kind: 'result', id: 'c1', result: { ok: true, value: [] } },
    ]);
    expect(records('listTasks')).toMatchObject([
      {
        caller: { subjectId: A },
        trace: { cause: { kind: 'request' }, correlationId: 'r-1' },
      },
    ]);
  });

  test('UC, не объявленный сессией (getTaskAssignee) — OPERATION_NOT_FOUND с модулем и UC, UC не исполнен', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await send(link, callOf('c1', 'getTaskAssignee', { taskId: A }, 'r-1'));

    expect(pushed.of('result')).toMatchObject([
      {
        id: 'c1',
        result: {
          ok: false,
          error: {
            code: 'OPERATION_NOT_FOUND',
            payload: { module: 'todo', uc: 'getTaskAssignee' },
          },
        },
      },
    ]);
    expect(records('getTaskAssignee')).toEqual([]);
  });
});

/** `call` сессии, который кончается по слову теста: кто начался и когда. */
class HeldCalls {
  readonly started: string[] = [];
  private readonly held = new Map<
    string,
    PromiseWithResolvers<SerializedResult>
  >();

  readonly hold = (session: Session): void => {
    spyOn(session, 'call').mockImplementation((raw) => {
      const { requestId } = v.parse(v.object({ requestId: v.string() }), raw);
      const held = Promise.withResolvers<SerializedResult>();
      this.held.set(requestId, held);
      this.started.push(requestId);
      return held.promise;
    });
  };

  answer(requestId: string): void {
    this.held.get(requestId)?.resolve({ ok: true, value: [] });
  }

  fail(requestId: string): void {
    this.held.get(requestId)?.reject(new Error('бросок вызова'));
  }
}

/** Очередь микрозадач выполнена: освобождённое место уже занято. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('PageConnection — вызовы гостя разом (guestCalls, D-UI-300)', () => {
  let calls: HeldCalls;
  beforeEach(() => {
    calls = new HeldCalls();
  });

  const connect = async (guestCalls: number | undefined, token = 'g1') => {
    const w = guestWorld(2, undefined, {
      ...(guestCalls === undefined ? {} : { guestCalls }),
      onSession: calls.hold,
    });
    return { w, ...(await open(w, token)) };
  };

  const sendCalls = (link: ServerLink, count: number) =>
    Array.from({ length: count }, (_, n) =>
      send(link, callOf(`c${n + 1}`, 'listTasks', {}, `r${n + 1}`)),
    );

  const answered = (pushed: Pushed) =>
    pushed.of('result').map((m) => (m.kind === 'result' ? m.id : ''));

  test('сверх предела ждут в порядке прихода, отказа нет', async () => {
    const { w, pushed, link } = await connect(2);
    const sent = sendCalls(link, 5);

    expect(calls.started).toEqual(['r1', 'r2']);
    calls.answer('r2');
    await turn();
    expect(calls.started).toEqual(['r1', 'r2', 'r3']);
    for (const id of ['r1', 'r3', 'r4', 'r5']) {
      calls.answer(id);
      await turn();
    }
    await Promise.all(sent);

    expect(calls.started).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(answered(pushed)).toEqual(['c2', 'c1', 'c3', 'c4', 'c5']);
    expect(warns(w)).toEqual([]);
  });

  test(`идущих и ждущих вместе — ${CALL_LIMIT}: следующий — отказ, ни одного лишнего вызова`, async () => {
    const { w, pushed, link } = await connect(2);

    const sent = sendCalls(link, CALL_LIMIT + 1);

    expect(pushed.of('result')).toMatchObject([
      {
        id: `c${CALL_LIMIT + 1}`,
        result: { ok: false, error: { code: 'SERVER_INTERNAL' } },
      },
    ]);
    expect(calls.started).toHaveLength(2);
    expect(warns(w)).toHaveLength(1);
    for (let n = 1; n <= CALL_LIMIT; n += 1) {
      calls.answer(`r${n}`);
      await turn();
    }
    await Promise.all(sent);
    expect(calls.started).toHaveLength(CALL_LIMIT);
  });

  test.each([
    ['вошедшего', 1, 'tA'],
    ['гостя без поля', undefined, 'g1'],
  ])('у %s вызовы идут разом, как прежде', async (_, guestCalls, token) => {
    const { link } = await connect(guestCalls, token);

    sendCalls(link, 3);

    expect(calls.started).toEqual(['r1', 'r2', 'r3']);
  });

  const sendOp = (link: ServerLink, uc: string, requestId: string) =>
    send(link, callOf(requestId, uc, {}, requestId));

  test('команда стартует сразу: мест не ждёт и, кончившись, не освобождает', async () => {
    const { link } = await connect(1);
    sendOp(link, 'listTasks', 'r1');
    sendOp(link, 'listTasks', 'r2');
    const command = sendOp(link, 'createTask', 'w1');

    expect(calls.started).toEqual(['r1', 'w1']);
    calls.answer('w1');
    await command;
    await turn();
    expect(calls.started).toEqual(['r1', 'w1']);
    calls.answer('r1');
    await turn();
    expect(calls.started).toEqual(['r1', 'w1', 'r2']);
  });

  test('идущая команда мест чтениям не занимает', async () => {
    const { link } = await connect(1);
    sendOp(link, 'createTask', 'w1');
    sendOp(link, 'listTasks', 'r1');

    expect(calls.started).toEqual(['w1', 'r1']);
  });

  test('неизвестная операция идёт в сессию сразу', async () => {
    const { link } = await connect(1);
    sendOp(link, 'listTasks', 'r1');
    sendOp(link, 'nope', 'x1');

    expect(calls.started).toEqual(['r1', 'x1']);
  });

  test(`команды входят в ${CALL_LIMIT}`, async () => {
    const { pushed, link } = await connect(1);
    for (let n = 1; n <= CALL_LIMIT; n += 1) {
      sendOp(link, 'createTask', `w${n}`);
    }
    sendOp(link, 'listTasks', 'r1');

    expect(calls.started).toHaveLength(CALL_LIMIT);
    expect(answered(pushed)).toEqual(['r1']);
  });

  test('close: ждущие не начинаются и их receive кончается, идущий доходит', async () => {
    const { pushed, link } = await connect(1);
    const [first, ...waiting] = sendCalls(link, 3);

    link.close();
    await Promise.all(waiting);
    calls.answer('r1');
    await first;

    expect(calls.started).toEqual(['r1']);
    expect(pushed.of('result')).toEqual([]);
  });

  test('бросок вызова место освобождает', async () => {
    const { link } = await connect(1);
    const [first, second] = sendCalls(link, 2);

    calls.fail('r1');
    await expect(first).rejects.toThrow('бросок вызова');
    await turn();
    calls.answer('r2');
    await second;

    expect(calls.started).toEqual(['r1', 'r2']);
  });

  test('ping, watch и unwatch идут мимо очереди', async () => {
    const { pushed, link } = await connect(1);
    sendCalls(link, 2);

    send(link, { kind: 'ping' });
    send(link, { kind: 'watch', watch: 'w1', address: LIST });
    send(link, { kind: 'watch', watch: 'w1', address: LIST });
    send(link, { kind: 'unwatch', watch: 'w1' });
    send(link, { kind: 'watch', watch: 'w1', address: LIST });

    expect(pushed.messages.slice(1)).toStrictEqual([
      { kind: 'pong' },
      { kind: 'watch-refused', watch: 'w1' },
    ]);
  });

  test.each([
    ['ноль', 0],
    ['отрицательный', -1],
    ['дробный', 1.5],
    ['не число', Number.NaN],
    ['больше предела соединения', CALL_LIMIT + 1],
  ])('guestCalls %s — бросок сборки', (_name, guestCalls) => {
    expect(() => guestWorld(1, undefined, { guestCalls })).toThrow(
      'guestCalls',
    );
  });

  test.each([1, CALL_LIMIT])('guestCalls %d — годен', (guestCalls) => {
    expect(() => guestWorld(1, undefined, { guestCalls })).not.toThrow();
  });
});

describe('PageConnection — пульс (D-UI-265)', () => {
  test('ping — pong; UC не вызван, warn нет', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await send(link, { kind: 'ping' });

    expect(pushed.messages.slice(1)).toStrictEqual([{ kind: 'pong' }]);
    expect(records('listTasks')).toEqual([]);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toEqual([]);
  });

  test(`при ${CALL_LIMIT} занятых вызовах отвечает`, async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    const busy = Array.from({ length: CALL_LIMIT }, (_, n) =>
      send(link, callOf(`c${n}`, 'listTasks', {}, `r-${n}`)),
    );

    const ping = send(link, { kind: 'ping' });
    expect(pushed.messages.at(-1)).toStrictEqual({ kind: 'pong' });
    await Promise.all([...busy, ping]);
  });

  // Старая открытая страница на незнакомом кадре рвёт связь.
  test('страница без ping за время дольше asleepMs не получает ни одного pong', async () => {
    jest.useFakeTimers();
    try {
      const w = world();
      const { pushed, link } = await open(w, 'tA');
      await send(link, { kind: 'watch', watch: 'w1', address: ASSIGNED });
      await send(link, callOf('c1', 'listTasks', {}, 'r-1'));

      jest.advanceTimersByTime(2 * PULSE.asleepMs);
      await send(link, callOf('c2', 'listTasks', {}, 'r-2'));

      expect(pushed.of('result')).toHaveLength(2);
      expect(pushed.of('pong')).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('PageConnection — мусор на входе (ERR-01)', () => {
  const valid = callOf('c1', 'listTasks', {}, 'r-1');
  const garbage: { name: string; raw: string; id?: string }[] = [
    { name: 'не JSON', raw: '{не json' },
    { name: 'число', raw: '42' },
    { name: 'null', raw: 'null' },
    { name: 'массив', raw: '[]' },
    { name: 'неизвестный kind', raw: JSON.stringify({ kind: 'hop' }) },
    {
      name: 'лишнее поле ping',
      raw: JSON.stringify({ kind: 'ping', id: 'c1' }),
    },
    {
      name: 'лишнее поле сообщения',
      raw: JSON.stringify({ ...valid, uuid: B }),
      id: 'c1',
    },
    {
      name: 'след внутри вызова',
      raw: JSON.stringify({ ...valid, call: { ...valid.call, trace: {} } }),
      id: 'c1',
    },
    {
      name: 'вызывающий внутри вызова',
      raw: JSON.stringify({ ...valid, call: { ...valid.call, caller: B } }),
      id: 'c1',
    },
    {
      name: 'id длиннее 256 символов',
      raw: JSON.stringify({ ...valid, id: 'x'.repeat(257) }),
    },
  ];

  test.each(garbage)(
    '$name — один refused (с id, если конверт call разобрался), без броска, UC не вызван',
    async ({ raw, id }) => {
      const w = world();
      const { pushed, link } = await open(w, 'tA');

      await link.receive(raw);

      expect(pushed.messages.slice(1)).toStrictEqual([
        {
          kind: 'refused',
          reason: 'malformed',
          ...(id === undefined ? {} : { id }),
        },
      ]);
      expect(records('listTasks')).toEqual([]);
    },
  );

  test('мусор подряд — refused на каждый, warn один раз на соединение', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    for (const raw of ['{не json', '42', 'null']) await link.receive(raw);

    expect(pushed.of('refused')).toHaveLength(3);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toHaveLength(1);
  });

  /** `call`, вход которого — массивы: вся строка глубиной `depth`. */
  const nested = (depth: number, text = '') => {
    const arrays = depth - 2;
    const input =
      '['.repeat(arrays) + JSON.stringify(text) + ']'.repeat(arrays);
    return `{"kind":"call","id":"d","call":{"module":"todo","uc":"listTasks","requestId":"r-1","input":${input}}}`;
  };

  test('вложенность 64 разбирается, 65 — refused без id и без вызова, warn один', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await link.receive(nested(64));
    expect(pushed.of('result')).toHaveLength(1);
    const called = records('listTasks').length;

    await link.receive(nested(65));
    await link.receive('{'.repeat(40_000));

    expect(pushed.of('refused')).toStrictEqual([
      { kind: 'refused', reason: 'malformed' },
      { kind: 'refused', reason: 'malformed' },
    ]);
    expect(records('listTasks')).toHaveLength(called);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toHaveLength(1);
  });

  test('скобки внутри строк и за экранированной кавычкой — не вложенность', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await link.receive(nested(3, `${'['.repeat(200)}"\\${'{'.repeat(200)}`));

    expect(pushed.of('refused')).toEqual([]);
    expect(pushed.of('result')).toHaveLength(1);
  });

  test('после мусора соединение работает', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await link.receive('{не json');
    await send(link, valid);

    expect(pushed.of('result')).toMatchObject([
      { id: 'c1', result: { ok: true } },
    ]);
  });
});

describe('PageConnection — пределы соединения', () => {
  const valid = callOf('c1', 'listTasks', {}, 'r-1');

  test('строка длиннее предела — refused too-large до разбора, UC не вызван', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await link.receive(JSON.stringify(valid).padEnd(MAX_CLIENT_TEXT + 1, ' '));

    expect(pushed.messages.slice(1)).toStrictEqual([
      { kind: 'refused', reason: 'too-large' },
    ]);
    expect(records('listTasks')).toEqual([]);
  });

  test('строка ровно на пределе — разбирается и исполняется', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await link.receive(JSON.stringify(valid).padEnd(MAX_CLIENT_TEXT, ' '));

    expect(pushed.of('result')).toMatchObject([
      { id: 'c1', result: { ok: true } },
    ]);
  });

  test(`одновременных call — ${CALL_LIMIT}: следующий — result с SERVER_INTERNAL и один warn, остальные исполнены`, async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    const ids = Array.from({ length: CALL_LIMIT + 2 }, (_, n) => `c${n + 1}`);

    await Promise.all(
      ids.map((id) => send(link, callOf(id, 'listTasks', {}, `r-${id}`))),
    );

    const results = pushed.of('result');
    const refused = results.filter((m) => m.kind === 'result' && !m.result.ok);
    expect(results).toHaveLength(CALL_LIMIT + 2);
    expect(refused).toMatchObject([
      {
        id: `c${CALL_LIMIT + 1}`,
        result: { error: { code: 'SERVER_INTERNAL' } },
      },
      {
        id: `c${CALL_LIMIT + 2}`,
        result: { error: { code: 'SERVER_INTERNAL' } },
      },
    ]);
    expect(records('listTasks')).toHaveLength(CALL_LIMIT);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toHaveLength(1);
  });

  test('завершённые call освобождают место под новые', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    const ids = Array.from({ length: CALL_LIMIT }, (_, n) => `c${n + 1}`);
    await Promise.all(
      ids.map((id) => send(link, callOf(id, 'listTasks', {}, `r-${id}`))),
    );

    await send(link, callOf('after', 'listTasks', {}, 'r-after'));

    expect(pushed.of('result')).toContainEqual({
      kind: 'result',
      id: 'after',
      result: { ok: true, value: [] },
    });
  });

  test(`соединений одной личности — ${CONNECTION_LIMIT}: следующее refused, другой личности — можно; close освобождает место`, async () => {
    const w = world();
    const links = [];
    for (let n = 0; n < CONNECTION_LIMIT; n += 1) {
      links.push((await open(w, 'tA')).link);
    }
    const extra = new Pushed();

    const refused = await w.host.connect('tA', extra.push);
    const other = await w.host.connect('tB', new Pushed().push);
    links[0]?.close();
    const again = await w.host.connect('tA', new Pushed().push);

    expect(refused).toEqual({ ok: false, error: 'refused' });
    expect(extra.messages).toEqual([]);
    expect(other.ok).toBe(true);
    expect(again.ok).toBe(true);
  });
});

describe('PageConnection — watch и unwatch', () => {
  test('своё событие — сигнал без payload: событие, eventId и обезличенный след', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    await send(link, { kind: 'watch', watch: 'w1', address: LIST });

    await send(link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));
    await w.bus.delivered();

    const [message] = pushed.of('signal');
    expect(message).toStrictEqual({
      kind: 'signal',
      watch: 'w1',
      signal: {
        event: TaskEvents.created.name,
        eventId: expect.any(String),
        trace: expect.any(Object),
      },
    });
    const text = JSON.stringify(message);
    expect(text).not.toContain('Хлеб');
    expect(text).not.toContain(A);
    if (message?.kind !== 'signal') throw new Error('нужен signal');
    const { eventId } = message.signal;
    expect(message.signal.trace).toStrictEqual({
      cause: { kind: 'event', eventId },
      correlationId: eventId,
    });
  });

  test('чужое событие — сигнала нет (сопоставление по субъекту сессии)', async () => {
    const w = world();
    const a = await open(w, 'tA');
    const b = await open(w, 'tB');
    await send(b.link, { kind: 'watch', watch: 'w1', address: LIST });

    await send(a.link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));
    await w.bus.delivered();

    expect(b.pushed.of('signal')).toEqual([]);
  });

  test('адрес не декодируется — watch-refused и warn без данных адреса, без броска', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    await send(link, {
      kind: 'watch',
      watch: 'w1',
      address: { screen: 'нет/такого/экрана', params: {} },
    });

    expect(pushed.messages.slice(1)).toStrictEqual([
      { kind: 'watch-refused', watch: 'w1' },
    ]);
    const warns = w.logger.records.filter((r) => r.level === 'warn');
    expect(warns.length).toBeGreaterThan(0);
    expect(warns.some((r) => r.message.includes('нет/такого/экрана'))).toBe(
      false,
    );
  });

  test('повтор id подписки — watch-refused, прежняя подписка жива', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    await send(link, { kind: 'watch', watch: 'w1', address: LIST });

    await send(link, { kind: 'watch', watch: 'w1', address: LIST });
    await send(link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));
    await w.bus.delivered();

    expect(pushed.of('watch-refused')).toStrictEqual([
      { kind: 'watch-refused', watch: 'w1' },
    ]);
    expect(pushed.of('signal')).toHaveLength(1);
  });

  test('unwatch — после него сигналов нет; неизвестный id — молча', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    await send(link, { kind: 'watch', watch: 'w1', address: LIST });

    await send(link, { kind: 'unwatch', watch: 'w1' });
    await send(link, { kind: 'unwatch', watch: 'нет-такой' });
    await send(link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));
    await w.bus.delivered();

    expect(pushed.of('signal')).toEqual([]);
    expect(pushed.messages.map((m) => m.kind)).toEqual(['hello', 'result']);
  });

  test('предел подписок — 64: шестьдесят пятая watch-refused', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');

    for (let n = 1; n <= 65; n += 1) {
      await send(link, { kind: 'watch', watch: `w${n}`, address: LIST });
    }

    expect(pushed.of('watch-refused')).toStrictEqual([
      { kind: 'watch-refused', watch: 'w65' },
    ]);
  });

  test('N повторов id подписки — watch-refused на каждый, один warn; другой вид отказа — свой warn', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    for (let n = 1; n <= WATCH_LIMIT; n += 1) {
      await send(link, { kind: 'watch', watch: `w${n}`, address: LIST });
    }

    for (let n = 0; n < 5; n += 1) {
      await send(link, { kind: 'watch', watch: 'w1', address: LIST });
    }
    const repeatWarns = w.logger.records.filter((r) => r.level === 'warn');
    await send(link, { kind: 'watch', watch: 'сверх-1', address: LIST });
    await send(link, { kind: 'watch', watch: 'сверх-2', address: LIST });

    expect(pushed.of('watch-refused')).toHaveLength(7);
    expect(repeatWarns).toHaveLength(1);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toHaveLength(2);
  });

  test('unwatch освобождает место под подписку', async () => {
    const w = world();
    const { pushed, link } = await open(w, 'tA');
    for (let n = 1; n <= 64; n += 1) {
      await send(link, { kind: 'watch', watch: `w${n}`, address: LIST });
    }

    await send(link, { kind: 'unwatch', watch: 'w1' });
    await send(link, { kind: 'watch', watch: 'w65', address: LIST });

    expect(pushed.of('watch-refused')).toEqual([]);
  });

  test('close — подписки сняты: события соединению больше не приходят', async () => {
    const w = world();
    const first = await open(w, 'tA');
    const second = await open(w, 'tA');
    await send(first.link, { kind: 'watch', watch: 'w1', address: LIST });

    first.link.close();
    await send(
      second.link,
      callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'),
    );
    await w.bus.delivered();

    expect(first.pushed.of('signal')).toEqual([]);
  });
});

describe('PageDelivery', () => {
  test('notification — ровно {kind, notification, data, links, eventId}: без trace и recipient', async () => {
    const w = world();
    const b = await open(w, 'tB');

    await w.host.delivery.deliver(assignedFor(B, 'e-1'));

    expect(b.pushed.of('notification')).toStrictEqual([
      {
        kind: 'notification',
        notification: 'exampleUi/todo/taskAssigned',
        data: { title: 'Сыр' },
        links: [ASSIGNED],
        eventId: 'e-1',
      },
    ]);
    const text = JSON.stringify(b.pushed.of('notification'));
    expect(text).not.toContain('r-assign');
    expect(text).not.toContain(B);
  });

  test('кнопки-ссылки уведомления — outlinks в сообщении как в доставке (D-UI-168)', async () => {
    const w = world();
    const b = await open(w, 'tB');
    const outlinks = [
      { name: 'details', link: 'https://example.org/tasks/1' },
    ] as const;

    await w.host.delivery.deliver({ ...assignedFor(B, 'e-1'), outlinks });

    expect(b.pushed.of('notification')).toStrictEqual([
      {
        kind: 'notification',
        notification: 'exampleUi/todo/taskAssigned',
        data: { title: 'Сыр' },
        links: [ASSIGNED],
        outlinks,
        eventId: 'e-1',
      },
    ]);
  });

  test('все соединения получателя получают уведомление, чужие — нет', async () => {
    const w = world();
    const tab1 = await open(w, 'tB');
    const tab2 = await open(w, 'tB');
    const a = await open(w, 'tA');

    await w.host.delivery.deliver(assignedFor(B, 'e-1'));

    expect(tab1.pushed.of('notification')).toHaveLength(1);
    expect(tab2.pushed.of('notification')).toHaveLength(1);
    expect(a.pushed.of('notification')).toEqual([]);
  });

  test('у получателя нет соединения — не доставлено, без броска; позже подключившийся его не получает', async () => {
    const w = world();
    const a = await open(w, 'tA');

    await w.host.delivery.deliver(assignedFor(B, 'e-1'));
    const b = await open(w, 'tB');

    expect(a.pushed.of('notification')).toEqual([]);
    expect(b.pushed.of('notification')).toEqual([]);
  });

  test('уведомление длиннее MAX_SERVER_TEXT — соединение его не получило, warn есть', async () => {
    const w = world();
    const b = await open(w, 'tB');

    await w.host.delivery.deliver({
      ...assignedFor(B, 'e-1'),
      data: { title: 'x'.repeat(MAX_SERVER_TEXT) },
    });

    expect(b.pushed.of('notification')).toEqual([]);
    expect(w.logger.records.filter((r) => r.level === 'warn')).toHaveLength(1);
  });

  test('закрытое соединение уведомлений не получает', async () => {
    const w = world();
    const b = await open(w, 'tB');

    b.link.close();
    await w.host.delivery.deliver(assignedFor(B, 'e-1'));

    expect(b.pushed.of('notification')).toEqual([]);
  });
});

describe('PageHost — лог без пропуска и данных клиента', () => {
  test('неизвестный токен-страж и вызов со стражем во входе — стражей в логе нет', async () => {
    const w = world();
    const guardToken = 'страж-пропуска-неизвестный';
    const guardInput = 'страж-входа-вызова';

    await w.host.connect(guardToken, new Pushed().push);
    const { link } = await open(w, 'tA');
    await send(link, callOf('c1', 'createTask', { title: guardInput }, 'r-1'));
    await send(
      link,
      callOf('c2', 'getTaskAssignee', { taskId: guardInput }, 'r-2'),
    );
    await link.receive(`{не json ${guardInput}`);

    expect(w.logger.records.filter((r) => r.level === 'warn')).not.toEqual([]);
    const text = JSON.stringify(w.logger.records);
    expect(text).not.toContain(guardToken);
    expect(text).not.toContain(guardInput);
  });
});

describe('PageConnection — подписка вне приложения (D-UI-284)', () => {
  /** Приложение страниц из одного экрана набора — списка задач. */
  const narrow = UiAppDef.define({
    name: 'listPages',
    label: 'Только список',
    description: 'Приложение страниц из одного экрана.',
    set: ExampleUiSetDef,
    channel: PAGE_CHANNEL,
    stories: [],
    entries: {
      start: {
        label: 'Мои задачи',
        description: 'Список своих задач с начала.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
    },
  });

  test('чужой экран — watch-refused; следующие сообщения соединения работают', async () => {
    const w = world({ app: narrow });
    const { pushed, link } = await open(w, 'tA');

    await send(link, {
      kind: 'watch',
      watch: 'w1',
      address: { screen: CARD_ID, params: { taskId: TASK_A } },
    });
    await send(link, { kind: 'watch', watch: 'w2', address: LIST });
    await send(link, callOf('c1', 'createTask', { title: 'Хлеб' }, 'r-1'));
    await w.bus.delivered();

    expect(pushed.of('watch-refused')).toStrictEqual([
      { kind: 'watch-refused', watch: 'w1' },
    ]);
    expect(pushed.of('signal')).toMatchObject([{ watch: 'w2' }]);
  });
});

describe('PageHost — вклад вне приложения (D-UI-284)', () => {
  /** Приложение из одного списка задач: место вклада задач — на чужом экране. */
  const tasksOnly = UiAppDef.define({
    name: 'tasksOnly',
    label: 'Только задачи',
    description: 'Приложение с одним экраном набора.',
    set: ExampleUiSetDef,
    channel: PAGE_CHANNEL,
    stories: [],
    entries: {
      start: {
        label: 'Мои задачи',
        description: 'Список своих задач с начала.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
    },
  });

  test.each([
    ['учебное приложение', ExamplePagesUiAppDef, 0],
    ['приложение без экрана с местом вклада', tasksOnly, 1],
  ])('watch-plug: %s — свой исход', async (_name, app, refused) => {
    const w = world({ app });
    const { pushed, link } = await open(w, 'tA');

    await send(link, {
      kind: 'watch-plug',
      watch: 'w1',
      plug: 'exampleUi/todo/tasksSection',
      given: { userId: A },
    });

    expect(pushed.of('watch-refused')).toHaveLength(refused);
  });
});
