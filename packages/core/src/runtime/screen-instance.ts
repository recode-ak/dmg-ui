import type { TraceJson } from 'dmg-core';
import type { AddressJson } from '../address/address-codec.types';
import { ActionRun } from './action-run';
import type { ActRequest, LocalRequest } from './action-run.types';
import { InstanceQueue } from './instance-queue';
import { InstanceRecords } from './instance-records';
import { InstanceViews } from './instance-views';
import type {
  ActionOutcome,
  InstanceJson,
  InstanceView,
  LocalOutcome,
  ViewChange,
} from './outcome.types';
import type { RefreshSignal } from './ports.types';
import { RefusalText } from './refusal-text';
import type {
  InstanceLoad,
  InstanceStart,
  ScreenInstanceSpec,
} from './screen-instance.types';
import { REREAD_AFTER_MS, REREAD_SPREAD } from './screen-runtime.const';
import type { ScreenFrame } from './screen-unit.types';
import { SignalInbox } from './signal-inbox';

export type {
  InstanceLoad,
  InstanceStart,
  ScreenInstanceSpec,
} from './screen-instance.types';

/** Чем вызвано перечитывание: сигнал порта или канал — нужен только след. */
type RereadCause = Pick<RefreshSignal, 'trace'> & Partial<RefreshSignal>;

/** Назначенный повтор чтения; `due` — срок вышел. */
type Retry = { due: boolean; readonly cancel: () => void };

/**
 * Экземпляр экрана одной личности (D-UI-49): данные, состояние, ревизия,
 * подписка на перечитывание. `act`, `local` и перечитывание идут по одному
 * через очередь, канал ждёт её через `settled`; ревизия растёт только при
 * загрузке. Подписка живёт, пока экземпляр открыт и загружен: в отказе
 * сигналов нет. Чтение по сигналу не ответило — не отказ: вид и подписка
 * прежние, вид помечен `behind`, чтение повторяется (`REREAD_AFTER_MS` с
 * разбросом `REREAD_SPREAD`).
 */
export class ScreenInstance {
  private readonly spec: ScreenInstanceSpec;
  private readonly records: InstanceRecords;
  private readonly node: string;
  private readonly json: AddressJson;
  private readonly queue = new InstanceQueue();
  private readonly views: InstanceViews;
  private readonly listeners = new Set<(change: ViewChange) => void>();
  private unwatch: (() => void) | undefined;
  private loaded: InstanceLoad;
  private revision: number;
  private state: unknown;
  private trace: TraceJson;
  private closed = false;
  /** Сигнал ожидающего перечитывания; в очереди оно одно. */
  private pending: RereadCause | undefined;
  private pendingRun: Promise<void> | undefined;
  /** Идущее чтение по сигналу или повтору. */
  private reading: Promise<void> | undefined;
  /** Сигнал, чтение по которому не ответило; `retry` — назначенный повтор, пока они есть. */
  private missed:
    | { readonly signal: RereadCause; readonly retry?: Retry }
    | undefined;
  /** Сколько сроков повтора вышло с начала молчания — первого неудачного чтения. */
  private repeats = 0;

  private constructor(
    spec: ScreenInstanceSpec,
    parts: {
      readonly records: InstanceRecords;
      readonly node: string;
      readonly json: AddressJson;
      readonly views: InstanceViews;
      readonly unwatch: (() => void) | undefined;
    },
    start: InstanceStart,
    loaded: InstanceLoad,
  ) {
    this.spec = spec;
    this.records = parts.records;
    this.node = parts.node;
    this.json = parts.json;
    this.views = parts.views;
    this.unwatch = parts.unwatch;
    this.loaded = loaded;
    this.revision = start.revision + 1;
    this.state = loaded.status === 'ready' ? loaded.state : start.state;
    this.trace = start.trace;
  }

  /**
   * Подписка, затем загрузка; сигналы загрузки дают одно перечитывание.
   * Отказ или дефект загрузки — статус `refused`, подписка снята.
   */
  static async start(
    spec: ScreenInstanceSpec,
    start: InstanceStart,
  ): Promise<ScreenInstance> {
    const records = new InstanceRecords(
      spec.observer,
      crypto.randomUUID(),
      spec.faults,
    );
    const node = spec.ids.screen(spec.address.screen);
    const json = spec.codec.encode(spec.address);
    const views = new InstanceViews(
      spec.unit,
      node,
      json,
      spec.context,
      spec.reach,
    );
    const inbox = new SignalInbox();
    const unwatch = spec.refresh.watch(json, inbox.listener);
    const loaded = await ScreenInstance.load(
      spec,
      { records, views },
      start.trace,
      start.state,
    );
    const ready = loaded.status === 'ready';
    if (!ready) unwatch();
    const instance = new ScreenInstance(
      spec,
      { records, node, json, views, unwatch: ready ? unwatch : undefined },
      start,
      loaded,
    );
    records.opened(node, start.trace, instance.revision);
    if (ready) {
      inbox.attach((signal) => {
        void instance.refresh(signal);
      });
    }
    return instance;
  }

  /** Действие по запросу канала; исход — после всех шагов, без броска. */
  act(request: ActRequest): Promise<ActionOutcome> {
    return this.queue.run(async () => {
      const { unit, ids, address } = this.spec;
      const node =
        unit.action(request.action) === undefined
          ? this.node
          : ids.action(address.screen, request.action);
      this.records.acted(node, request.trace, this.revision);
      const end = await new ActionRun({
        unit,
        frame: this.frame(),
        closed: this.closed,
        revision: this.revision,
        context: this.spec.context,
        request,
        calls: this.spec.calls,
        reach: this.spec.reach,
        actionNode: node,
        ucs: this.spec.ucs,
        codec: this.spec.codec,
        records: this.records,
      }).run();
      let outcome: ActionOutcome;
      if (end.kind === 'stay') {
        await this.reload(request);
        outcome = {
          kind: 'stayed',
          revision: this.revision,
          ...(end.note === undefined ? {} : { note: end.note }),
        };
      } else {
        outcome = end.outcome;
      }
      if (outcome.kind === 'exited') this.close();
      this.records.outcome(node, request.trace, outcome);
      return outcome;
    });
  }

  /**
   * Локальное действие: новое состояние без UC и без смены ревизии. Дефект
   * кода — исход `refused`, экземпляр прежний; запись `defect` — со следом
   * последней загрузки: своего следа у локального действия нет.
   */
  local(request: LocalRequest): Promise<LocalOutcome> {
    return this.queue.run(async () => {
      const { unit } = this.spec;
      if (this.closed) return { kind: 'unavailable', reason: 'closed' };
      if (!unit.hasLocal(request.name)) {
        return { kind: 'unavailable', reason: 'unknown' };
      }
      const frame = this.frame();
      if (frame === undefined) {
        return { kind: 'unavailable', reason: 'disabled' };
      }
      try {
        const answer = unit.availability(
          request.name,
          frame,
          this.spec.context,
        );
        if (answer.kind !== 'available') {
          return { kind: 'unavailable', reason: 'disabled' };
        }
        const next = unit.applyLocal(request.name, request.input, frame);
        if (!next.ok) return { kind: 'rejected', issues: next.error.issues };
        const changed = { ...frame, state: next.value };
        this.loaded = this.views.ready(changed);
        this.state = next.value;
      } catch (error) {
        const node = this.spec.ids.action(
          this.spec.address.screen,
          request.name,
        );
        const stage = `Экран ${unit.def.name}, локальное действие ${request.name}`;
        this.records.defect(node, this.trace, error, stage);
        return { kind: 'refused', refusal: unit.refusals.defect() };
      }
      this.notify(this.trace, 'local');
      return { kind: 'changed' };
    });
  }

  /**
   * Перечитывание по сигналу — в очереди, `read` со следом сигнала. Пока
   * перечитывание ждёт очереди, новые сигналы лишь заменяют его след.
   * Закрытый экземпляр или экземпляр в отказе сигнал не берёт.
   */
  refresh(signal: RereadCause): Promise<void> {
    this.pending = signal;
    return this.schedule();
  }

  /**
   * Догнать пропущенное: вид `behind` — перечитать сейчас, не дожидаясь
   * повтора и не тратя его; чтение уже идёт или ждёт очереди — дождаться
   * его. Не ответило — вид прежний. Свежему виду делать нечего.
   */
  catchUp(): Promise<void> {
    const running = this.pendingRun ?? this.reading;
    if (running !== undefined) return running;
    return this.missed === undefined ? Promise.resolve() : this.schedule();
  }

  /**
   * Чтение в очереди, одно на всех ждущих: по последнему сигналу, без него —
   * по пропущенному. К своей очереди пропущенного может не остаться: экран
   * прочитало действие.
   */
  private schedule(): Promise<void> {
    if (this.pendingRun !== undefined) return this.pendingRun;
    const run: Promise<void> = this.queue.run(async () => {
      const next = this.pending ?? this.missed?.signal;
      this.pending = undefined;
      this.pendingRun = undefined;
      if (next === undefined || this.unwatch === undefined) return;
      this.reading = run;
      try {
        await this.reread(next);
      } finally {
        this.reading = undefined;
      }
    });
    this.pendingRun = run;
    return run;
  }

  /** Чтение по сигналу: ответ — новый вид, молчание — прежний с пометкой. */
  private async reread(signal: RereadCause): Promise<void> {
    const loaded = await this.read(signal.trace);
    if (this.closed) return;
    if (ScreenInstance.silent(loaded)) {
      this.miss(signal);
      return;
    }
    this.accept(loaded, signal.trace);
    this.records.refreshed(this.node, signal.trace, this.revision);
    this.notify(signal.trace, 'refreshed');
  }

  /** Отработали задачи, поставленные до вызова: действия, локальные действия, перечитывание. */
  settled(): Promise<void> {
    return this.queue.idle();
  }

  /** Вид для канала при текущей ревизии. */
  view(): InstanceView {
    const view = this.views.view(this.revision, this.loaded);
    const behind = this.behind();
    return behind === undefined ? view : { ...view, behind };
  }

  snapshot(): InstanceJson {
    return { address: this.json, state: this.state, revision: this.revision };
  }

  /** Подписка на изменение вида с причиной и ревизией. Возвращает отписку. */
  onChange(listener: (change: ViewChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Закрыть: снять подписку перечитывания; дальше действия недоступны. */
  close(): void {
    this.closed = true;
    this.stopWatch();
  }

  /**
   * Перечитать на месте после дела: ревизия + 1; не `ready` — подписка снята.
   * Молчание при `keepsView` — вид прежний, как при чтении по сигналу.
   */
  private async reload({ trace, keepsView }: ActRequest): Promise<void> {
    const loaded = await this.read(trace);
    if (this.closed) return;
    if (keepsView === true && ScreenInstance.silent(loaded)) {
      this.miss({ trace });
      return;
    }
    this.accept(loaded, trace);
    this.notify(trace, 'acted');
  }

  /** Чтение не ответило: о данных ничего не известно. */
  private static silent(loaded: InstanceLoad): boolean {
    return (
      loaded.status === 'refused' && RefusalText.unanswered(loaded.refusal)
    );
  }

  private read(trace: TraceJson): Promise<InstanceLoad> {
    const { spec, records, views, state } = this;
    return ScreenInstance.load(spec, { records, views }, trace, state);
  }

  /** Прочитанное — новый вид: пропущенного больше нет. */
  private accept(loaded: InstanceLoad, trace: TraceJson): void {
    this.forget();
    this.loaded = loaded;
    if (loaded.status === 'ready') this.state = loaded.state;
    else this.stopWatch();
    this.revision += 1;
    this.trace = trace;
  }

  /**
   * Чтение по сигналу не ответило: вид прежний. Невышедший срок повтора
   * остаётся — поток событий его не откладывает; вышел — назначен следующий,
   * если остался.
   */
  private miss(signal: RereadCause): void {
    const before = this.behind();
    const held = this.missed?.retry;
    const retry = held?.due === false ? held : this.retry();
    this.missed = retry === undefined ? { signal } : { signal, retry };
    if (this.behind() !== before) this.notify(signal.trace, 'behind');
  }

  /** Очередной повтор по часам экрана; повторы кончились — `undefined`. */
  private retry(): Retry | undefined {
    const wait = this.wait();
    if (wait === undefined) return undefined;
    const retry: Retry = {
      due: false,
      cancel: this.spec.after(wait, () => {
        retry.due = true;
        this.repeats += 1;
        void this.catchUp();
      }),
    };
    return retry;
  }

  /** Срок очередного повтора с разбросом; повторы кончились — `undefined`. */
  private wait(): number | undefined {
    const base = REREAD_AFTER_MS[this.repeats];
    if (base === undefined) return undefined;
    const shift = (2 * this.spec.random() - 1) * REREAD_SPREAD;
    return Math.round(base * (1 + shift));
  }

  private forget(): void {
    this.missed?.retry?.cancel();
    this.missed = undefined;
    this.repeats = 0;
  }

  private behind(): InstanceView['behind'] {
    if (this.missed === undefined) return undefined;
    return this.missed.retry === undefined ? 'waiting' : 'retrying';
  }

  private stopWatch(): void {
    this.forget();
    const unwatch = this.unwatch;
    this.unwatch = undefined;
    unwatch?.();
  }

  private frame(): ScreenFrame | undefined {
    if (this.loaded.status !== 'ready') return undefined;
    const { data, state } = this.loaded;
    return { params: this.spec.address.params, data, state };
  }

  /** Слушатели вида; бросок слушателя — в `faults`, исполнение идёт дальше. */
  private notify(trace: TraceJson, cause: ViewChange['cause']): void {
    const change: ViewChange = { cause, revision: this.revision };
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch (error) {
        this.records.fault(this.node, trace, error);
      }
    }
  }

  /** Загрузка юнита и вид; отказ — запись `refused`, дефект — `defect`. */
  private static async load(
    spec: ScreenInstanceSpec,
    {
      records,
      views,
    }: { readonly records: InstanceRecords; readonly views: InstanceViews },
    trace: TraceJson,
    prevState: unknown,
  ): Promise<InstanceLoad> {
    const { unit, address, context, calls, ucs, ids } = spec;
    const node = ids.screen(address.screen);
    const code = {
      locale: context.locale,
      timeZone: context.timeZone,
      subject: context.subject,
    };
    const where = `Экран ${unit.def.name}`;
    const res = await unit.load(
      address.params,
      { calls, ucs, trace },
      code,
      prevState,
      {
        readOnly: context.readOnly,
        cuts: (action) => spec.reach.cuts(unit.def, action),
      },
    );
    if (res.kind === 'refused') {
      records.refused(node, trace, res.refusal, res.plug);
      return { status: 'refused', refusal: res.refusal };
    }
    let cause: unknown;
    let stage: string;
    if (res.kind === 'defect') {
      cause = res.cause;
      stage = `${where}: загрузка`;
    } else {
      try {
        return views.ready({
          params: address.params,
          data: res.data,
          state: res.state,
        });
      } catch (error) {
        cause = error;
        stage = `${where}: вид`;
      }
    }
    records.defect(node, trace, cause, stage);
    return { status: 'refused', refusal: unit.refusals.defect() };
  }
}
