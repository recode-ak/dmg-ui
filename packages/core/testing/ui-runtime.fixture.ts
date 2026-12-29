import {
  type AnyUseCaseDef,
  CoreErrors,
  IssueText,
  type OutputOf,
  ok,
  type SerializedResult,
  Trace,
} from 'dmg-core';
import { ListTasksUcDef } from 'dmg-core/testing/example';
import {
  type AddressJson,
  type AppCodeLoaders,
  NotificationActions,
  type PlugWatch,
  type RefreshPort,
  type RefreshSignal,
  type RenderContext,
  ScreenRuntime,
  type UcCall,
  type UcPort,
  type UiFault,
} from 'dmg-ui';
import {
  exampleCodes,
  exampleSubject,
  TASK_A,
  TASK_B,
  TaskCardScreenDef,
  TaskListScreenDef,
  taskState,
} from 'dmg-ui/example';
import * as v from 'valibot';
import { MemoryUiObserver } from './memory-ui-observer';

// Заглушки портов исполнителя на учебном примере — помощники тестов
// `runtime/` (из входа `testing` не экспортируются: деталь тестов ядра).

/** Выход `listTasks` по умолчанию: открытая и выполненная задача владельца — state целиком. */
export const TASKS = [
  taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open' }),
  taskState({ uuid: TASK_B, title: 'Молоко', status: 'done' }),
];

/** Контекст рендера по умолчанию: свой вызывающий-владелец, не только чтение. */
export const testRenderContext: RenderContext = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
  subject: exampleSubject,
};

/** След входящего сигнала канала с заданным `requestId`. */
export const requestTrace = (requestId: string) =>
  Trace.fromRequest({ requestId }).toJSON();

/** Сигнал перечитывания: след — причина-событие, цепочка запроса `correlationId`. */
export const refreshSignal = (
  event: string,
  eventId: string,
  correlationId = 'r-cause',
): RefreshSignal => ({
  event,
  eventId,
  trace: Trace.fromEvent({ eventId, correlationId }).toJSON(),
});

/**
 * Ответ стаба на UC `U` (R-65): успех — выход `U`, ошибка — любая
 * сериализованная (общие ошибки ядра — тоже ответ UC); статический или
 * функцией от вызова.
 */
export type StubAnswer<U extends AnyUseCaseDef> =
  | SerializedResult<OutputOf<U>>
  | ((
      call: UcCall,
    ) =>
      | SerializedResult<OutputOf<U>>
      | Promise<SerializedResult<OutputOf<U>>>);

/** Ответ в карте стаба: тип UC стёрт, Def — для сверки схемой выхода. */
type Entry = {
  readonly uc: AnyUseCaseDef;
  readonly answer: StubAnswer<AnyUseCaseDef>;
};

/**
 * Порт вызова UC: записывает вызовы, отвечает заданным по имени UC. Ответ
 * типизирован выходом UC; успех сверяется схемой выхода (R-54), код ошибки —
 * с `errors` UC и ошибками ядра: статический — сразу в `answer`, функция и
 * `hold` — при вызове: бросок, его текст — в `console.error` (у загрузки
 * экрана бросок станет отказом и записью в `kit.faults`).
 * Текст броска — имя UC и пути полей, без значений закрытых полей (ERR-07).
 * Схема выхода с `transform`, меняющим тип, разбирается ещё раз — ответ в
 * форме выхода может не пройти: ограничение стаба.
 */
export class StubUcPort implements UcPort {
  readonly calls: UcCall[] = [];
  private readonly answers = new Map<string, Entry>();

  answer<U extends AnyUseCaseDef>(uc: U, result: StubAnswer<U>): this {
    // Ответ положен с типом выхода этого Def: в карте тип стёрт.
    const answer =
      typeof result === 'function'
        ? (result as StubAnswer<AnyUseCaseDef>)
        : StubUcPort.checked(uc, result);
    this.answers.set(uc.name, { uc, answer });
    return this;
  }

  /** Ответ на `uc` ждёт, пока тест не вызовет возвращённую функцию. */
  hold<U extends AnyUseCaseDef>(
    uc: U,
  ): (result: SerializedResult<OutputOf<U>>) => void {
    let release: (result: SerializedResult<OutputOf<U>>) => void = () => {};
    const gate = new Promise<SerializedResult<OutputOf<U>>>((resolve) => {
      release = resolve;
    });
    this.answer(uc, () => gate);
    return (result) => release(result);
  }

  /** Имена вызванных UC по порядку. */
  names(): string[] {
    return this.calls.map((call) => call.uc);
  }

  async call(call: UcCall): Promise<SerializedResult> {
    this.calls.push(call);
    const entry = this.answers.get(call.uc);
    if (entry === undefined) {
      throw new Error(`StubUcPort: нет ответа на ${call.uc}`);
    }
    const { uc, answer } = entry;
    if (typeof answer !== 'function') return answer;
    const result = await answer(call);
    try {
      return StubUcPort.checked(uc, result);
    } catch (error) {
      // Бросок при вызове код экрана превратит в отказ: текст — в вывод теста.
      console.error(error instanceof Error ? error.message : error);
      throw error;
    }
  }

  /**
   * Успех — выход схемы UC, как у настоящего UC (лишние ключи срезаны,
   * умолчания подставлены), не по схеме — бросок; ошибка — с кодом из
   * `errors` UC или общих ошибок ядра (`UseCaseErrorOf`: чужой код клиент
   * восстановил бы как `SERVER_INTERNAL`), иначе бросок.
   */
  private static checked(
    uc: AnyUseCaseDef,
    result: SerializedResult,
  ): SerializedResult {
    if (!result.ok) {
      const { code } = result.error;
      const known = [...uc.errors, ...Object.values(CoreErrors)].some(
        (error) => error.code === code,
      );
      if (known) return result;
      throw new Error(
        `StubUcPort: ответ ${uc.name} — ошибка ${code} не из errors UC и не ошибка ядра`,
      );
    }
    const parsed = v.safeParse(uc.output, result.value);
    if (parsed.success) return ok(parsed.output);
    const issues = parsed.issues
      .map((issue) => {
        const text = IssueText.of(uc.output, issue);
        const path = v.getDotPath(issue);
        return path === null ? text : `${path}: ${text}`;
      })
      .join('; ');
    throw new Error(
      `StubUcPort: ответ ${uc.name} не по схеме выхода: ${issues}`,
    );
  }
}

type Watch = {
  readonly address: AddressJson;
  readonly listener: (signal: RefreshSignal) => void;
};

type StubPlugWatch = {
  readonly target: PlugWatch;
  readonly listener: (signal: RefreshSignal) => void;
};

/**
 * Порт перечитывания: помнит подписки экранов и вкладов, `emit` раздаёт
 * сигнал всем, `emitPlug` — подпискам одного вклада.
 */
export class StubRefreshPort implements RefreshPort {
  /** Подписки и отписки вкладов по порядку: `+id given`, `-id given`. */
  readonly plugLog: string[] = [];
  private readonly watches = new Set<Watch>();
  private readonly plugWatches = new Set<StubPlugWatch>();

  watch(
    address: AddressJson,
    listener: (signal: RefreshSignal) => void,
  ): () => void {
    const entry = { address, listener };
    this.watches.add(entry);
    return () => {
      this.watches.delete(entry);
    };
  }

  watchPlug(
    target: PlugWatch,
    listener: (signal: RefreshSignal) => void,
  ): () => void {
    const entry = { target, listener };
    const text = `${target.plug} ${JSON.stringify(target.given)}`;
    this.plugWatches.add(entry);
    this.plugLog.push(`+${text}`);
    return () => {
      if (this.plugWatches.delete(entry)) this.plugLog.push(`-${text}`);
    };
  }

  emit(signal: RefreshSignal): void {
    const all = [...this.watches, ...this.plugWatches];
    for (const { listener } of all) listener(signal);
  }

  /** Сигнал действующим подпискам вклада `plug`. */
  emitPlug(plug: string, signal: RefreshSignal): void {
    for (const { target, listener } of [...this.plugWatches]) {
      if (target.plug === plug) listener(signal);
    }
  }

  /** Действующие подписки вкладов. */
  watchingPlugs(): PlugWatch[] {
    return [...this.plugWatches].map((entry) => entry.target);
  }

  /** Адреса действующих подписок. */
  watching(): AddressJson[] {
    return [...this.watches].map((entry) => entry.address);
  }
}

const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Порты через JSON в обе стороны: вызов, ответ, адрес и сигнал. */
export const jsonPorts = (
  ucs: UcPort,
  refresh: RefreshPort,
): { readonly ucs: UcPort; readonly refresh: RefreshPort } => ({
  ucs: {
    call: async (call) => viaJson(await ucs.call(viaJson(call))),
  },
  refresh: {
    watch: (address, listener) =>
      refresh.watch(viaJson(address), (signal) => listener(viaJson(signal))),
    watchPlug: (target, listener) =>
      refresh.watchPlug(viaJson(target), (signal) => listener(viaJson(signal))),
  },
});

/** Отложенные вызовы исполнителя вручную: `tick` — срок ближайшего вышел. */
export class StubClock {
  private readonly entries = new Set<{ ms: number; run: () => void }>();

  readonly after = (ms: number, run: () => void): (() => void) => {
    const entry = { ms, run };
    this.entries.add(entry);
    return () => {
      this.entries.delete(entry);
    };
  };

  /** Сроки ожидающих вызовов. */
  waiting(): number[] {
    return [...this.entries].map((entry) => entry.ms);
  }

  /** Ближайший вызов; `false` — ждать нечего. */
  tick(): boolean {
    const [next] = [...this.entries].sort((a, b) => a.ms - b.ms);
    if (next === undefined) return false;
    this.entries.delete(next);
    next.run();
    return true;
  }
}

/**
 * Исполнитель на заглушках: `listTasks` отвечает `TASKS`, остальные UC —
 * по `ucs.answer` теста. Набор и приложение — из сборки кода: сборка
 * приложения даёт его состав (отрезанное и подсказки дверей), сборка набора
 * — исполнитель без приложения.
 */
export class RuntimeKit {
  readonly ucs = new StubUcPort().answer(ListTasksUcDef, ok([...TASKS]));
  readonly refresh = new StubRefreshPort();
  readonly observer = new MemoryUiObserver();
  /** Сроки повторов чтения: сами не наступают, `tick()` — по одному. */
  readonly clock = new StubClock();
  /** Разброс сроков повтора: середина — сроки ровно по ряду; тест подменяет. */
  random: () => number = () => 0.5;
  /** Сырые броски кода экрана и слушателей — точка диагностики `faults`. */
  readonly faults: UiFault[] = [];
  readonly runtime: ScreenRuntime;
  /** Действия уведомления на том же порте UC и наблюдателе. */
  readonly actions: NotificationActions;

  constructor(codes: AppCodeLoaders = exampleCodes()) {
    const { set, app } = codes;
    this.runtime = new ScreenRuntime({
      set,
      codes,
      ...(app === undefined ? {} : { app }),
      ucs: this.ucs,
      refresh: this.refresh,
      observer: this.observer,
      after: this.clock.after,
      random: () => this.random(),
      faults: (fault) => this.faults.push(fault),
    });
    this.actions = new NotificationActions({
      set,
      codes,
      ucs: this.ucs,
      observer: this.observer,
    });
  }

  /** Параметры `open`/`restore`: контекст поверх `testRenderContext`. */
  static options(context: Partial<RenderContext> = {}, requestId = 'r-open') {
    return {
      context: { ...testRenderContext, ...context },
      trace: requestTrace(requestId),
    };
  }

  /** Список с первой страницы; `context` — поверх `testRenderContext`. */
  openList(context: Partial<RenderContext> = {}) {
    return this.runtime.open(
      TaskListScreenDef.at({ page: 0 }),
      RuntimeKit.options(context),
    );
  }

  /** Карточка задачи `TASK_A`. */
  openCard() {
    return this.runtime.open(
      TaskCardScreenDef.at({ taskId: TASK_A }),
      RuntimeKit.options(),
    );
  }
}
