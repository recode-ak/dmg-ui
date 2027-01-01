import type { Result } from 'dmg-core';
import * as v from 'valibot';
import { PAGE_CHANNEL } from '../page-channel.const';
import { ClientMessage } from '../wire/page-messages';
import type {
  RefusedMessage,
  ServerMessage,
} from '../wire/page-messages.types';
import { PAGE_CLOSE } from '../wire/page-wire.const';
import type { ServerLink } from '../wire/page-wire.types';
import { deeperThan } from './line-depth';
import {
  FRAME_LIMIT,
  FRAME_SIZE,
  GUEST_FRAME_LIMIT,
  MAX_CLIENT_DEPTH,
  SOCKET_LOGS,
  STOP_CLOSE,
} from './page-server.const';
import type {
  PageFrameLimit,
  PageServerSocket,
  PageSocketsSpec,
  SocketState,
} from './page-server.types';

/** Ответ на двоичный кадр — тот же отказ, что на мусор (ERR-01). */
const BINARY_REFUSED: RefusedMessage = { kind: 'refused', reason: 'malformed' };

const PONG: ServerMessage = { kind: 'pong' };

const isPing = (data: string | Uint8Array): boolean => {
  if (typeof data !== 'string' || deeperThan(data, MAX_CLIENT_DEPTH)) {
    return false;
  }
  try {
    const parsed = v.safeParse(ClientMessage, JSON.parse(data));
    return parsed.success && parsed.output.kind === 'ping';
  } catch {
    return false;
  }
};

/** Негодный предел кадров — бросок; `name` — чей предел, для текста. */
const checked = (
  name: string,
  { burst, perSecond }: PageFrameLimit,
): PageFrameLimit => {
  if (!Number.isSafeInteger(burst) || burst < 1) {
    throw new Error(
      `PageSockets: предел кадров${name}: burst — целое от 1, а не ${burst}`,
    );
  }
  if (!Number.isFinite(perSecond) || perSecond <= 0) {
    throw new Error(
      `PageSockets: предел кадров${name}: perSecond — число больше 0, а не ${perSecond}`,
    );
  }
  return { burst, perSecond };
};

/**
 * Мост событий сокета сервера к порту серверной половины (D-UI-71): открытие —
 * `connect` по пропуску, кадр — `receive`, закрытие — освобождение связи,
 * остановка — дождаться начатого и закрыть сокеты. Кадры сокета чаще предела
 * — закрытие `PAGE_CLOSE.flood` (D-UI-287): пределы вызовов и подписок
 * отказывают мгновенно и цикл событий не берегут. У гостя предел свой,
 * меньший; общего на все сокеты нет.
 * Допущения: таймеров нет (мёртвый сокет закрывает сервер сокетов); кадр до
 * `hello` — нарушение протокола, честный клиент до него не пишет; методы
 * зовутся без `this` от сервера сокетов — привязка передаёт их лямбдами.
 * @see ./page-sockets.test.ts
 */
export class PageSockets {
  private readonly states = new Map<PageServerSocket, SocketState>();
  /** Начатые `connect` и `receive`, в том числе у уже ушедших сокетов. */
  private readonly running = new Set<Promise<void>>();
  private stopping: Promise<void> | undefined;

  private readonly limit: PageFrameLimit;
  private readonly guestLimit: PageFrameLimit;
  private readonly clock: NonNullable<PageSocketsSpec['clock']>;

  /** Негодный предел кадров — бросок сборки. */
  constructor(private readonly spec: PageSocketsSpec) {
    const frames = spec.frames ?? FRAME_LIMIT;
    this.limit = checked('', frames);
    this.guestLimit = checked(
      ' гостя',
      spec.frames?.guest ?? {
        burst: Math.min(this.limit.burst, GUEST_FRAME_LIMIT.burst),
        perSecond: Math.min(this.limit.perSecond, GUEST_FRAME_LIMIT.perSecond),
      },
    );
    this.clock = spec.clock ?? { now: () => Date.now() };
  }

  /**
   * Сокет открыт: соединение по пропуску. Отказ — закрытие `PAGE_CLOSE.refused`;
   * сбой хоста — закрытие и `error`. После `stop()` — сразу закрытие 1001.
   * Промис не отклоняется.
   */
  open(socket: PageServerSocket): Promise<void> {
    if (this.stopping !== undefined) {
      socket.close(STOP_CLOSE);
      return Promise.resolve();
    }
    const state: SocketState = {
      link: undefined,
      closed: false,
      binaryWarned: false,
      receiving: 0,
      opened: Promise.resolve(),
      limit: this.limit,
      frames: this.limit.burst,
      filled: this.clock.now(),
    };
    this.states.set(socket, state);
    state.opened = this.connect(socket, state);
    this.track(state.opened);
    return state.opened;
  }

  /**
   * Кадр клиента. Каждый, в том числе `ping`, двоичный и во время остановки,
   * берётся из запаса сокета по размеру: один и ещё по одному за каждые
   * `FRAME_SIZE` символов (байт двоичного); запаса не хватило — один `warn` и закрытие
   * `PAGE_CLOSE.flood`. Строка — в `receive` сразу, без ожидания предыдущей:
   * порядок начала обработки — порядок прихода (`watch` раньше `call`).
   * Двоичный — `refused`, соединение живо. До связи — закрытие
   * `PAGE_CLOSE.protocol`. После закрытия — без действия; после `stop()`, пока
   * сокет ждёт начатое, — `pong` на `ping`, прочее не исполняется.
   */
  message(socket: PageServerSocket, data: string | Uint8Array): void {
    const state = this.states.get(socket);
    if (state === undefined || state.closed) return;
    const size = typeof data === 'string' ? data.length : data.byteLength;
    if (!this.spend(state, 1 + Math.floor(size / FRAME_SIZE))) {
      state.closed = true;
      this.spec.logger.warn(PAGE_CHANNEL, SOCKET_LOGS.flood);
      socket.close(PAGE_CLOSE.flood);
      return;
    }
    // Остановка ждёт начатого: без `pong` клиент порвал бы сокет по тишине
    // раньше, чем получит ответ.
    if (this.stopping !== undefined) {
      if (isPing(data)) socket.send(JSON.stringify(PONG));
      return;
    }
    if (state.link === undefined) {
      state.closed = true;
      this.spec.logger.warn(PAGE_CHANNEL, SOCKET_LOGS.early);
      socket.close(PAGE_CLOSE.protocol);
      return;
    }
    if (typeof data !== 'string') {
      if (!state.binaryWarned) {
        state.binaryWarned = true;
        this.spec.logger.warn(PAGE_CHANNEL, SOCKET_LOGS.binary);
      }
      socket.send(JSON.stringify(BINARY_REFUSED));
      return;
    }
    // Текст броска не пишется: в нём может быть сообщение клиента (ERR-07).
    const received = state.link.receive(data).catch(() => {
      this.spec.logger.error(PAGE_CHANNEL, SOCKET_LOGS.receive);
    });
    state.receiving += 1;
    this.track(
      received.then(() => {
        state.receiving -= 1;
        if (this.stopping !== undefined && state.receiving === 0) {
          this.leave(socket, state);
        }
      }),
    );
  }

  /**
   * Сокет закрыт: связь закрывается — доставка, подписки и сессия
   * освобождены; если `connect` ещё идёт — по его завершении. Повтор и чужой
   * сокет — без действия. Промис разрешается, когда освобождено.
   */
  async close(socket: PageServerSocket): Promise<void> {
    const state = this.states.get(socket);
    if (state === undefined) return;
    this.states.delete(socket);
    state.closed = true;
    if (state.link === undefined) {
      await state.opened;
      return;
    }
    this.release(state.link);
  }

  /**
   * Остановка сервера: новые соединения не принимаются, кадры не исполняются.
   * Сокет без начатого закрывается кодом 1001 сразу, с начатым `receive` —
   * после последнего; недоустановленный — сразу, его `connect` дожидаются.
   * Промис — когда начатое кончилось; срока нет, не отклоняется, повтор —
   * тот же.
   */
  stop(): Promise<void> {
    if (this.stopping !== undefined) return this.stopping;
    for (const [socket, state] of this.states) {
      if (state.receiving === 0) this.leave(socket, state);
    }
    this.stopping = Promise.allSettled(this.running).then(() => {});
    return this.stopping;
  }

  /**
   * Взять цену кадра из запаса, пополнив его по прошедшему времени; без таймеров.
   * Часы ушли назад — пополнения нет, отсчёт — от нового времени.
   */
  private spend(state: SocketState, cost: number): boolean {
    const now = this.clock.now();
    const passed = Math.max(0, now - state.filled);
    state.filled = now;
    state.frames = Math.min(
      state.limit.burst,
      state.frames + (passed * state.limit.perSecond) / 1000,
    );
    if (state.frames < cost) return false;
    state.frames -= cost;
    return true;
  }

  private track(work: Promise<void>): void {
    this.running.add(work);
    const done = () => this.running.delete(work);
    work.then(done, done);
  }

  /** Закрыть сокет остановкой, если ещё не закрыт. */
  private leave(socket: PageServerSocket, state: SocketState): void {
    if (state.closed) return;
    state.closed = true;
    socket.close(STOP_CLOSE);
  }

  /** Бросок `close` связи убил бы процесс: в лог без его текста (ERR-07). */
  private release(link: ServerLink): void {
    try {
      link.close();
    } catch {
      this.spec.logger.error(PAGE_CHANNEL, SOCKET_LOGS.close);
    }
  }

  private async connect(
    socket: PageServerSocket,
    state: SocketState,
  ): Promise<void> {
    const push = (text: string) => {
      if (!state.closed) socket.send(text);
    };
    let res: Result<ServerLink, 'refused'>;
    try {
      res = await this.spec.host.connect(socket.data.token, push);
    } catch {
      // Текст броска не пишется: в нём может быть пропуск (ERR-07).
      this.spec.logger.error(PAGE_CHANNEL, SOCKET_LOGS.connect);
      this.refuse(socket, state);
      return;
    }
    if (!res.ok) {
      this.refuse(socket, state);
      return;
    }
    // Сокет закрыт, пока шёл `connect`: связь закрывается сразу.
    if (state.closed) {
      this.release(res.value);
      return;
    }
    state.link = res.value;
    if (res.value.guest) {
      state.limit = this.guestLimit;
      state.frames = Math.min(state.frames, this.guestLimit.burst);
    }
  }

  /** Соединение не принято: сокет закрывается, если ещё не закрыт. */
  private refuse(socket: PageServerSocket, state: SocketState): void {
    if (state.closed) return;
    state.closed = true;
    socket.close(PAGE_CLOSE.refused);
  }
}
