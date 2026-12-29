import type { AddressJson, InstanceView, ScreenInstance } from 'dmg-ui';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageFormSent } from '../view/page-form-sent';
import type { PageConfirm, PageViewState } from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import { PAGE_NOTES, PAGE_REGIONS } from './page-client.const';
import type {
  OwedMarks,
  PageRegionName,
  PageSlotJson,
  PageSnapshot,
  PendingConfirm,
  RegionMarks,
  RegionSlot,
} from './page-client.types';
import type { PagePlacements } from './page-placements';
import { unanswered } from './page-unanswered';

/** Действие могло записаться, а экран с тех пор не прочитан. */
const UNCONFIRMED = {
  note: PAGE_NOTES.unconfirmed,
  check: PAGE_NOTES.unconfirmed,
} as const;

/**
 * Области страницы по перечню `PAGE_REGIONS` и политика переходов: куда
 * открыть экран, решает `PagePlacements`. В области — один живой
 * экземпляр: открытие закрывает прежний сразу, в область встаёт экземпляр
 * последнего начатого открытия. Каждое изменение — новое значение
 * `PageViewState` в ячейке области (D-UI-70). Без связи непустая область
 * помечена `stale: 'offline'` до перечитывания (D-UI-74); отказ из-за обрыва
 * на место прежнего вида не встаёт (D-UI-241).
 */
export class PageRegions {
  private readonly slots = new Map<PageRegionName, RegionSlot>();
  private tickets = 0;
  private online = true;

  /** `onFault` — бросок слушателя ячейки: узел — экран области или канал. */
  constructor(
    onFault: (node: string, error: unknown) => void,
    private readonly placements: PagePlacements,
  ) {
    for (const name of PAGE_REGIONS) {
      this.slots.set(name, PageRegions.empty(onFault));
    }
  }

  /** Источник состояния области — один объект на всё время жизни вкладки. */
  source(name: PageRegionName): ViewSource<PageViewState> {
    return this.slot(name).cell;
  }

  state(name: PageRegionName): PageViewState {
    return this.slot(name).cell.get();
  }

  instance(name: PageRegionName): ScreenInstance | undefined {
    return this.slot(name).instance;
  }

  /** Адрес последнего открытия области; очищенной — нет. */
  last(name: PageRegionName): AddressJson | undefined {
    return this.slot(name).last;
  }

  /** Связь есть: новые данные областей читаются по текущему соединению. */
  get connected(): boolean {
    return this.online;
  }

  /** Данные области — с прежнего соединения или ждут соединения. */
  behind(name: PageRegionName): boolean {
    return this.slot(name).behind;
  }

  /** Область уже читается: по сигналу или восстановлением. */
  refreshing(name: PageRegionName): boolean {
    const { refresh, resync } = this.slot(name);
    return refresh !== undefined || resync !== undefined;
  }

  /** Отметки области; каждая новая — другой объект. */
  marks(name: PageRegionName): RegionMarks {
    return this.slot(name).marks;
  }

  /** Ожидающее подтверждение области. */
  pending(name: PageRegionName): PendingConfirm | undefined {
    return this.slot(name).marks.confirm;
  }

  /** Куда ведёт исход `moved` на экран `screen` из области (без `from` — ссылка). */
  target(from: PageRegionName | undefined, screen: string): PageRegionName {
    const current =
      from === undefined ? undefined : this.slot(from).instance?.view().screen;
    return this.placements.target(from, current, screen);
  }

  /**
   * Начало открытия, синхронно: прежний экземпляр закрыт, область в
   * `loading` с адресом и отметками. Возвращает жетон для `place`.
   */
  opening(
    name: PageRegionName,
    address: AddressJson,
    marks: RegionMarks = {},
  ): number {
    const slot = this.slot(name);
    this.release(slot);
    slot.marks = marks;
    slot.loading = address;
    slot.last = address;
    slot.ticket = this.ticket();
    slot.behind = !this.online;
    this.publish(slot);
    return slot.ticket;
  }

  /**
   * Экземпляр открытия в область; жетон не последний — экземпляр закрыт,
   * область не тронута. `behind` — экземпляр открыт с контекстом прежнего
   * соединения: помечен, как без связи, до перечитывания.
   */
  place(
    name: PageRegionName,
    ticket: number,
    instance: ScreenInstance,
    behind = false,
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) {
      instance.close();
      return;
    }
    slot.loading = undefined;
    slot.instance = instance;
    slot.unlisten = instance.onChange(() => this.changed(slot));
    slot.behind = behind || !this.online;
    this.publish(slot);
  }

  /**
   * Открытие с жетоном отказало: область всё ещё грузится им — пуста с
   * отметками; вставшая или занятая другим открытием — не тронута. Сомнение
   * и «выполнено», взятые повтором, сильнее `marks`: экран так и не прочитан.
   */
  failed(
    name: PageRegionName,
    ticket: number | undefined,
    marks: RegionMarks,
  ): void {
    const slot = this.slot(name);
    if (ticket === undefined || slot.ticket !== ticket) return;
    if (slot.loading === undefined) return;
    this.release(slot);
    if (PageRegions.lasting(slot.marks) === undefined) slot.marks = marks;
    this.publish(slot);
  }

  /**
   * Начало восстановления области по новому соединению: новый жетон, прежний
   * вид на месте с `refreshing`. Возвращает жетон для `replace`.
   */
  resyncing(name: PageRegionName): number {
    const slot = this.slot(name);
    slot.ticket = this.ticket();
    slot.resync = slot.ticket;
    this.publish(slot);
    return slot.ticket;
  }

  /**
   * Восстановленный экземпляр встаёт на место прежнего: прежний закрыт,
   * отметки заменены на `marks` (по умолчанию сняты), обещанные `owe` отметки
   * встают поверх прочитанного вида и отказа чтения без ответа, не отказа
   * приложения. Чтение без ответа сомнения и «выполнено» не забывает
   * (D-UI-249). Жетон не последний (переход во время восстановления) —
   * восстановленный закрыт, область не тронута.
   */
  replace(
    name: PageRegionName,
    ticket: number,
    instance: ScreenInstance,
    marks: RegionMarks = {},
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) {
      instance.close();
      return;
    }
    const view = instance.view();
    const lost = PageRegions.lost(view);
    const said =
      slot.owed !== undefined && (lost || view.status === 'ready')
        ? slot.owed.fresh
        : lost
          ? (PageRegions.lasting(marks) ?? PageRegions.lasting(slot.marks))
          : undefined;
    this.release(slot);
    slot.marks = said === undefined ? marks : { ...marks, ...said };
    slot.instance = instance;
    slot.unlisten = instance.onChange(() => this.changed(slot));
    slot.behind = !this.online;
    this.publish(slot);
  }

  /**
   * Заметка о причине перечитывания: `fresh` встанет с прочитанным видом,
   * `offline` — пока область без связи. Открытие, очистка и отказ чтения её
   * отменяют.
   */
  owe(name: PageRegionName, offline: string, fresh: OwedMarks): void {
    const slot = this.slot(name);
    slot.owed = { offline, fresh };
    if (slot.behind) this.mark(name, { note: offline });
  }

  /**
   * Что сохраняет «Повторить» (D-UI-249): обещанное перечитыванию — как есть;
   * сомнение и «выполнено»; свою заметку отказавшего или ещё грузящегося
   * экрана. Заметка пустой области — текст сбоя, он не переносится.
   */
  retained(name: PageRegionName): RegionMarks {
    const slot = this.slot(name);
    if (slot.owed !== undefined) return slot.owed.fresh;
    const view = slot.instance?.view();
    const { note, check } = slot.marks;
    // Отказ чтения без ответа уже говорит нужными словами.
    if (check !== undefined && view !== undefined && PageRegions.lost(view)) {
      return { ...(note === undefined ? {} : { note }), check };
    }
    const lasting = PageRegions.lasting(slot.marks);
    if (lasting !== undefined) {
      return lasting.note === PAGE_NOTES.unread
        ? { note: PAGE_NOTES.done }
        : lasting;
    }
    const own = view?.status === 'refused' || slot.loading !== undefined;
    return own && note !== undefined ? { note } : {};
  }

  /** Заметка с признаком проверки и замечания — то, что переживает смену прав. */
  remarks(name: PageRegionName): RegionMarks {
    const { note, check, issues } = this.slot(name).marks;
    return {
      ...(note === undefined ? {} : { note }),
      ...(check === undefined ? {} : { check }),
      ...(issues === undefined ? {} : { issues }),
    };
  }

  /**
   * Прочитанное восстановлением с жетоном не показывается: прежний экземпляр
   * на месте. Без `marks` — связь пропала, перечитает следующее соединение;
   * с ними — перечитывать больше не будут, обещанное `owe` забыто.
   */
  resyncAborted(
    name: PageRegionName,
    ticket: number,
    marks?: RegionMarks,
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) return;
    slot.resync = undefined;
    if (marks !== undefined) {
      slot.marks = marks;
      slot.owed = undefined;
    }
    this.publish(slot);
  }

  /**
   * Восстановление с жетоном не удалось: область всё ещё его — пуста с
   * отметками; сомнение и «выполнено» сильнее `marks`.
   */
  resyncFailed(name: PageRegionName, ticket: number, marks: RegionMarks): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) return;
    const lasting = PageRegions.lasting(slot.owed?.fresh ?? slot.marks);
    this.release(slot);
    slot.marks = lasting ?? marks;
    this.publish(slot);
  }

  /** Связь пропала: каждая непустая область помечена до перечитывания. */
  disconnect(): void {
    this.online = false;
    for (const name of PAGE_REGIONS) {
      const slot = this.slot(name);
      if (slot.instance === undefined && slot.loading === undefined) continue;
      slot.behind = true;
      // Непроверенное действие переживает обрыв: область перечитает `attach`,
      // и проверять останется глазами (D-UI-248).
      const { check, note } = slot.marks;
      if (check !== undefined && note !== undefined) {
        const { unconfirmed } = PAGE_NOTES;
        const fresh = { note: unconfirmed, check: unconfirmed };
        slot.owed ??= { offline: note, fresh };
      }
      if (slot.owed !== undefined) slot.marks = { note: slot.owed.offline };
      this.publish(slot);
    }
  }

  /** Связь есть; пометки областей снимает их перечитывание или открытие. */
  connect(): void {
    this.online = true;
  }

  /** Область пуста: экземпляр закрыт, идущее открытие отменено, остаются отметки. */
  clear(name: PageRegionName, marks: RegionMarks = {}): void {
    const slot = this.slot(name);
    this.release(slot);
    slot.last = undefined;
    slot.marks = marks;
    slot.ticket = this.ticket();
    this.publish(slot);
  }

  /** Отметки области после сигнала — заменяют прежние целиком. */
  mark(name: PageRegionName, marks: RegionMarks): void {
    const slot = this.slot(name);
    slot.marks = marks;
    this.publish(slot);
  }

  /**
   * Сигнал перечитывания по адресу: готовая область с этим адресом —
   * `refreshing` до `settled()` экземпляра (D-UI-49). Склеенные сигналы —
   * один период: признак снимает только последний жетон. Область с данными
   * прежнего соединения сигнал пропускает: её перечитает восстановление.
   */
  signalled(address: AddressJson): void {
    const key = JSON.stringify(address);
    for (const name of PAGE_REGIONS) {
      const slot = this.slot(name);
      const instance = slot.instance;
      if (instance === undefined || slot.behind) continue;
      const view = instance.view();
      if (view.status !== 'ready' || JSON.stringify(view.address) !== key) {
        continue;
      }
      const started = slot.refresh === undefined;
      const token = this.ticket();
      slot.refresh = token;
      if (started) this.publish(slot);
      const done = () => {
        if (slot.refresh !== token || slot.instance !== instance) return;
        slot.refresh = undefined;
        this.publish(slot);
      };
      // Отказ задачи очереди — тоже конец перечитывания.
      instance.settled().then(done, done);
    }
  }

  /** Снимок областей с экземпляром — в форме JSON (без `state: undefined`). */
  snapshot(): PageSnapshot {
    const slots: Partial<Record<PageRegionName, PageSlotJson>> = {};
    for (const name of PAGE_REGIONS) {
      const instance = this.slot(name).instance;
      if (instance === undefined) continue;
      const { address, revision, state } = instance.snapshot();
      slots[name] = {
        address,
        revision,
        ...(state === undefined ? {} : { state }),
      };
    }
    return slots;
  }

  /** Вид экземпляра изменился; не `ready` — перечитывания больше не будет. */
  private changed(slot: RegionSlot): void {
    const view = slot.instance?.view();
    if (view?.status !== 'ready') slot.refresh = undefined;
    // Экран снят чтением без ответа: «проверь, прежде чем повторить» рядом с
    // «Повторить» не годится. Без связи это не отказ — виден прежний вид.
    const { check } = slot.marks;
    if (check !== undefined && !slot.behind && view && PageRegions.lost(view)) {
      slot.marks = { ...slot.marks, ...UNCONFIRMED };
    }
    this.publish(slot);
  }

  private release(slot: RegionSlot): void {
    slot.unlisten?.();
    slot.instance?.close();
    slot.instance = undefined;
    slot.unlisten = undefined;
    slot.loading = undefined;
    slot.refresh = undefined;
    slot.resync = undefined;
    slot.behind = false;
    slot.held = undefined;
    slot.owed = undefined;
  }

  private publish(slot: RegionSlot): void {
    slot.cell.set(PageRegions.stateOf(slot, PageRegions.shown(slot)));
  }

  private ticket(): number {
    this.tickets += 1;
    return this.tickets;
  }

  private slot(name: PageRegionName): RegionSlot {
    const slot = this.slots.get(name);
    if (slot === undefined) {
      throw new Error(`PageRegions: нет области ${name}`);
    }
    return slot;
  }

  /** Вопрос наружу — без входа и меты; ключ запроса — внутренним путём. */
  private static question(pending: PendingConfirm): PageConfirm {
    const { action, label, description } = pending;
    const confirm = { action, label, description };
    const requestId = pending.meta?.requestId;
    if (requestId !== undefined) PageFormSent.ask(confirm, requestId);
    return confirm;
  }

  /** Вид — отказ чтения без ответа: экран не прочитан (D-UI-249). */
  private static lost(view: InstanceView): boolean {
    return view.status === 'refused' && view.refusal !== undefined
      ? unanswered(view.refusal)
      : false;
  }

  /** Что не забывает чтение без ответа: сомнение и «выполнено». */
  private static lasting(marks: RegionMarks): RegionMarks | undefined {
    const { check, note } = marks;
    if (check !== undefined) return UNCONFIRMED;
    return note === PAGE_NOTES.unread || note === PAGE_NOTES.done
      ? { note }
      : undefined;
  }

  /**
   * Вид экземпляра для области. Ядро перечитывает экран на месте, и обрыв
   * посреди чтения оставляет тот же экземпляр в отказе — не ответе сервера:
   * пока данные области с прежнего соединения, показан последний готовый вид
   * (D-UI-241). Отказ, пришедший при живой связи, готовый вид забывает.
   */
  private static shown(slot: RegionSlot): InstanceView | undefined {
    const view = slot.instance?.view();
    if (view?.status === 'refused' && slot.behind && slot.held !== undefined) {
      return slot.held;
    }
    slot.held = view?.status === 'ready' ? view : undefined;
    return view;
  }

  /**
   * Новое значение состояния по слоту: только данные JSON. `offline` — у
   * непустой области с данными прежнего соединения, важнее `revision`.
   */
  private static stateOf(
    slot: RegionSlot,
    view: InstanceView | undefined,
  ): PageViewState {
    const { note, check, issues = [], confirm } = slot.marks;
    const empty = slot.instance === undefined && slot.loading === undefined;
    const stale = slot.behind && !empty ? 'offline' : slot.marks.stale;
    const marks = {
      refreshing: slot.refresh !== undefined || slot.resync !== undefined,
      ...(stale === undefined ? {} : { stale }),
      ...(note === undefined ? {} : { note }),
      // Без связи проверять нечем (D-UI-248).
      ...(check === undefined || slot.behind ? {} : { check: true as const }),
      issues,
      ...(confirm === undefined
        ? {}
        : { confirm: PageRegions.question(confirm) }),
    };
    if (view !== undefined) {
      switch (view.status) {
        case 'ready':
          return { status: view.status, address: view.address, view, ...marks };
        case 'refused': {
          const failed = PageRegions.lost(view)
            ? { failed: true as const }
            : {};
          const { status, address } = view;
          return { status, address, view, ...marks, ...failed };
        }
        default:
          return PageRegions.unknown(view.status);
      }
    }
    if (slot.loading !== undefined) {
      return { status: 'loading', address: slot.loading, ...marks };
    }
    return {
      status: 'empty',
      ...marks,
      ...(slot.last === undefined ? {} : { failed: true }),
    };
  }

  private static empty(
    onFault: (node: string, error: unknown) => void,
  ): RegionSlot {
    const cell: ViewCell<PageViewState> = new ViewCell<PageViewState>(
      { status: 'empty', refreshing: false, issues: [] },
      (error) => onFault(cell.get().address?.screen ?? PAGE_CHANNEL, error),
    );
    return {
      cell,
      instance: undefined,
      unlisten: undefined,
      marks: {},
      owed: undefined,
      last: undefined,
      loading: undefined,
      ticket: 0,
      refresh: undefined,
      resync: undefined,
      behind: false,
      held: undefined,
    };
  }

  /** Статус вида, которого не знает `switch` (новый в ядре), — дефект канала, бросок (ERR-06). */
  private static unknown(status: never): never {
    throw new Error(
      `PageRegions: неизвестный статус вида ${JSON.stringify(status)}`,
    );
  }
}
