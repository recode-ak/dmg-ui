import type { PageClock } from '../client/page-clock.types';
import type { PageDrafts } from '../view/page-drafts.types';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import { MODULE_CONTRACT } from './module.const';
import type {
  ModuleCode,
  ModuleEntry,
  ModuleGiven,
  ModuleHolder,
  ModuleHost,
  ModuleSlotGiven,
  Shown,
  SlotState,
  Unlinked,
} from './module.types';
import { ModuleKept } from './module-kept';

/** Чем место пользуется: часы, срок показа, переход и журнал сбоев. */
export type ModuleSlotSpec = {
  readonly clock: PageClock;
  /** Сколько ждать от начала загрузки до показа, мс. */
  readonly limitMs: number;
  go(href: string): void;
  faults(module: string, error: unknown): void;
  /** Где лежит `ModuleHost.keep`; нет — в памяти этого места. */
  readonly drafts?: PageDrafts;
};

type Failure = Extract<SlotState, { status: 'failed' }>['reason'];

/** Показ в своём узле; `shown` нет, пока идёт `show`. */
type View<Target> = {
  readonly node: Target;
  /** Сохранённое модулем, прочитанное при этом показе. */
  readonly kept: ModuleGiven['kept'];
  /** Чей это показ: `owner()` черновиков в его начале. */
  readonly owner: string;
  /** Снят из-за смены человека: не пишет и после возврата прежнего. */
  retired?: true;
  shown?: Shown;
};

/** Один модуль в месте: от `put` до смены модуля или `clear`. */
type Session<Target> = {
  entry: ModuleEntry<Target>;
  given: ModuleSlotGiven;
  attempt: number;
  view?: View<Target>;
  /** Отмена срока показа. */
  cancel?: () => void;
};

const EMPTY: SlotState = { status: 'empty' };

/**
 * Место под один модуль: загрузка, показ, обновление, отказ и уборка. Без
 * связи код не запрашивается (браузер помнит неудачный `import()` до
 * перезагрузки), а приезжавший показывается; не приехал за срок — `slow`,
 * приехал, а показ не готов за срок — `crashed` (D-UI-240). Код, приехавший
 * после срока, показывается сам; после смены модуля — нет. Сменился
 * человек (`drafts.owner`) — следующий `put` показывает модуль заново с его
 * `kept`, `keep` прежнего показа не пишет. Узел
 * снимается раньше, чем модуль убирает своё, и уборки никто не ждёт.
 * @see ./module-slot.test.ts
 */
export class ModuleSlot<Target> implements ViewSource<SlotState> {
  /** Номер показа на все места вкладки: `ModuleHost.id`. */
  private static shows = 0;
  /** Входы, чей код вкладка уже получала: им связь не нужна. */
  private static readonly loaded = new WeakSet<object>();
  private readonly state = new ViewCell<SlotState>(EMPTY, (error) =>
    this.spec.faults(this.session?.entry.passport.name ?? '', error),
  );
  private session: Session<Target> | undefined;
  private readonly drafts: PageDrafts;

  constructor(
    private readonly holder: ModuleHolder<Target>,
    private readonly spec: ModuleSlotSpec,
  ) {
    if (spec.drafts !== undefined) {
      this.drafts = spec.drafts;
      return;
    }
    const store = new PageMemoryDrafts();
    this.drafts = { store, owner: () => '' };
  }

  get(): SlotState {
    return this.state.get();
  }

  subscribe(listener: (state: SlotState) => void): () => void {
    return this.state.subscribe(listener);
  }

  /**
   * Тот же модуль — новое данное в тот же узел, после смены человека — показ
   * заново; после `crashed` — показ заново только при новом `at`: смена одного
   * `app` (мигнула связь) уронила бы его ещё раз. Другой модуль — прежний
   * убран, новый грузится.
   */
  put(entry: ModuleEntry<Target>, given: ModuleSlotGiven): void {
    const current = this.session;
    if (current?.entry.passport.name === entry.passport.name) {
      const moved =
        JSON.stringify(current.given.at) !== JSON.stringify(given.at);
      current.entry = entry;
      current.given = given;
      // Упавший показ не на что обновить: новый адрес — показ заново.
      if (this.get().status === 'waiting') this.load(current);
      else if (this.crashed() && moved) this.retry();
      else if (this.get().status === 'failed') this.relink(current);
      else if (this.foreign(current.view)) this.reshow(current);
      else this.update(current);
      return;
    }
    if (current !== undefined) this.end(current);
    const session = { entry, given, attempt: 0 };
    this.session = session;
    this.load(session);
  }

  /** Показ прежнего человека: набранное в нём — не нынешнего. */
  private foreign(view: View<Target> | undefined): boolean {
    return view !== undefined && view.owner !== this.drafts.owner();
  }

  private reshow(session: Session<Target>): void {
    if (session.view !== undefined) session.view.retired = true;
    this.drop(session);
    this.load(session);
  }

  private crashed(): boolean {
    const state = this.get();
    return state.status === 'failed' && state.reason === 'crashed';
  }

  /**
   * Из `failed` — загрузка и показ заново следующей попыткой; из `slow` —
   * ждать то, что уже едет, новым сроком.
   */
  retry(): void {
    const session = this.session;
    const state = this.get();
    if (session === undefined || state.status !== 'failed') return;
    if (state.reason === 'slow') {
      this.wait(session);
      return;
    }
    session.attempt += 1;
    this.load(session);
  }

  clear(): void {
    const session = this.session;
    this.session = undefined;
    if (session !== undefined) this.end(session);
    this.state.set(EMPTY);
  }

  private load(session: Session<Target>): void {
    const { attempt, entry } = session;
    const link = ModuleSlot.unlinked(session.given);
    if (link !== undefined && !ModuleSlot.loaded.has(entry)) {
      this.await(session, link);
      return;
    }
    const code = new Promise<ModuleCode<Target>>((resolve) => {
      resolve(entry.load(attempt));
    });
    this.wait(session);
    code.then(
      (arrived) => {
        if (ModuleSlot.known(arrived)) ModuleSlot.loaded.add(entry);
        this.arrived(session, arrived);
      },
      (error) => {
        if (this.session !== session || session.attempt !== attempt) return;
        const state = this.get();
        const pending =
          state.status === 'loading' ||
          (state.status === 'failed' && state.reason === 'slow');
        if (!pending || session.view !== undefined) return;
        this.fail(session, 'unavailable', error);
      },
    );
  }

  /** Связи нет — ждём её: ни загрузки, ни срока. */
  private await(session: Session<Target>, link: Unlinked): void {
    session.cancel?.();
    const state = this.get();
    const module = session.entry.passport.name;
    if (
      state.status === 'waiting' &&
      state.module === module &&
      state.link === link
    ) {
      return;
    }
    this.state.set({ status: 'waiting', module, link });
  }

  /** Отказ на месте тот же, а связь сменилась. */
  private relink(session: Session<Target>): void {
    const state = this.get();
    if (state.status !== 'failed') return;
    const link = ModuleSlot.unlinked(session.given);
    if (state.link === link) return;
    const { module, reason } = state;
    this.state.set({
      status: 'failed',
      module,
      reason,
      ...(link === undefined ? {} : { link }),
    });
  }

  private static unlinked({ app }: ModuleSlotGiven): Unlinked | undefined {
    return app.link === 'online' ? undefined : app.link;
  }

  /** Состояние `loading` со сроком показа от этого мига. */
  private wait(session: Session<Target>): void {
    session.cancel?.();
    session.cancel = this.spec.clock.after(this.spec.limitMs, () => {
      const error = new Error(`модуль не показан за ${this.spec.limitMs} мс`);
      // Показ начат — ждать нечего, сломан модуль; нет — код ещё едет.
      if (session.view === undefined) this.fail(session, 'slow', error);
      else this.crash(session, error);
    });
    this.state.set({ status: 'loading', module: session.entry.passport.name });
  }

  /** Код любой попытки годится, пока место ждёт его: грузится, едет долго или отказано. */
  private arrived(session: Session<Target>, code: ModuleCode<Target>): void {
    if (this.session !== session || session.view !== undefined) return;
    const state = this.get();
    const late =
      state.status === 'failed' &&
      (state.reason === 'slow' || state.reason === 'unavailable');
    if (state.status !== 'loading' && !late) return;
    if (!ModuleSlot.known(code)) {
      this.fail(session, 'outdated', new Error('незнакомый договор модуля'));
      return;
    }
    if (late) this.wait(session);
    this.show(session, code);
  }

  /** Приехавшее — код модуля этого договора; кусок мог отдать что угодно. */
  private static known(code: unknown): boolean {
    if (typeof code !== 'object' || code === null) return false;
    const { contract, show } = code as Partial<ModuleCode<never>>;
    return contract === MODULE_CONTRACT && typeof show === 'function';
  }

  private show(session: Session<Target>, code: ModuleCode<Target>): void {
    let view: View<Target> | undefined;
    ModuleSlot.shows += 1;
    const id = `module-${ModuleSlot.shows}`;
    let shown: Shown;
    const { given } = session;
    try {
      const module = session.entry.passport.name;
      const owner = this.drafts.owner();
      const kept = new ModuleKept(this.drafts.store, owner, module);
      const host: ModuleHost = {
        id,
        go: (href) => this.spec.go(href),
        keep: (name, draft) => {
          // Человек сменился — этим показом уже набирает не тот.
          if (view?.retired || this.drafts.owner() !== owner) return;
          try {
            kept.keep(name, draft);
          } catch (error) {
            this.spec.faults(module, error);
          }
        },
        failed: (error) => {
          if (view !== undefined && session.view === view) {
            this.crash(session, error);
          }
        },
      };
      const saved = kept.all();
      view = { node: this.holder.open(), kept: saved, owner };
      session.view = view;
      shown = code.show(view.node, { ...given, kept: saved }, host);
    } catch (error) {
      this.crash(session, error);
      return;
    }
    // Место сняло показ, пока модуль показывался: `host.failed` или `clear`.
    if (session.view !== view) {
      this.remove(session, shown);
      return;
    }
    view.shown = shown;
    // Данное сменилось из самого `show`: `update` тогда ещё не было.
    if (session.given !== given) {
      this.update(session);
      if (session.view !== view) return;
    }
    const done = () => {
      if (session.view !== view) return;
      session.cancel?.();
      this.state.set({ status: 'shown', module: session.entry.passport.name });
    };
    if (shown.ready === undefined) {
      done();
      return;
    }
    shown.ready.then(done, (error) => {
      if (session.view === view) this.crash(session, error);
    });
  }

  private update(session: Session<Target>): void {
    const { view, given } = session;
    try {
      view?.shown?.update({ ...given, kept: view.kept });
    } catch (error) {
      this.crash(session, error);
    }
  }

  private crash(session: Session<Target>, error: unknown): void {
    this.drop(session);
    this.fail(session, 'crashed', error);
  }

  private fail(
    session: Session<Target>,
    reason: Failure,
    error: unknown,
  ): void {
    session.cancel?.();
    const module = session.entry.passport.name;
    this.spec.faults(module, error);
    const link = ModuleSlot.unlinked(session.given);
    this.state.set({
      status: 'failed',
      module,
      reason,
      ...(link === undefined ? {} : { link }),
    });
  }

  private end(session: Session<Target>): void {
    session.cancel?.();
    this.drop(session);
  }

  /** Узел снят сразу, модуль убирает своё следом. */
  private drop(session: Session<Target>): void {
    const { view } = session;
    if (view === undefined) return;
    delete session.view;
    try {
      this.holder.close(view.node);
    } catch (error) {
      this.spec.faults(session.entry.passport.name, error);
    }
    if (view.shown !== undefined) this.remove(session, view.shown);
  }

  /** `remove` — следующим ходом: модуль мог сам позвать `host.failed`. Сбой соседей не касается. */
  private remove(session: Session<Target>, shown: Shown): void {
    const module = session.entry.passport.name;
    Promise.resolve()
      .then(() => shown.remove())
      .catch((error) => this.spec.faults(module, error));
  }
}
