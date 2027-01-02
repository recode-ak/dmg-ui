import { CoreErrors } from 'dmg-core';
import {
  type AddressJson,
  type InstanceView,
  RefusalText,
  type ScreenInstance,
} from 'dmg-ui';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageFormSent } from '../view/page-form-sent';
import type { PageConfirm, PageViewState } from '../view/page-view-state.types';
import { drawsWords } from '../view/page-view-words';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import { PAGE_NOTES, PAGE_REGIONS } from './page-client.const';
import type {
  PageRegionName,
  PageSameScreen,
  PageSlotJson,
  PageSnapshot,
  PendingConfirm,
  RegionSlot,
} from './page-client.types';
import type { PagePlacements } from './page-placements';
import { PageWords } from './page-words';
import type { PageGesture, PageSaid } from './page-words.types';

/** Строки о словах, которых область не показывает, — `PageLeftActs`. */
type PageRows = {
  put(region: PageRegionName, address: AddressJson, words: PageWords): void;
  take(region: PageRegionName, address: AddressJson): PageWords;
};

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
    /** Экран ушёл из области: закрывает его принявший. */
    private readonly onLeft: (instance: ScreenInstance) => void,
    /** Слова, которые области нечем показать, — строками. */
    private readonly rows: PageRows,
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
  offline(name: PageRegionName): boolean {
    return this.slot(name).offline;
  }

  /** Область уже читается: по сигналу или восстановлением. */
  refreshing(name: PageRegionName): boolean {
    return this.rereading(name) || this.slot(name).resync !== undefined;
  }

  /** Экземпляр области читает по сигналу. */
  rereading(name: PageRegionName): boolean {
    return this.slot(name).refresh !== undefined;
  }

  /** Время жеста: сказанное позже него он не снимает. */
  now(): number {
    return this.ticket();
  }

  /** Открытие экрана области: перечитывание и «Повторить» его не меняют. */
  visit(name: PageRegionName): number {
    return this.slot(name).visit;
  }

  /** Нажато действие на экземпляре области; время нажатия. */
  press(name: PageRegionName, instance: ScreenInstance): number {
    const at = this.ticket();
    this.slot(name).press = { at, instance };
    return at;
  }

  /**
   * После `since` человек начал здесь новое: область открыли или закрыли, или
   * нажали действие на другом экземпляре. Действия того же экземпляра идут
   * очередью и сменить его экран друг другу не мешают.
   */
  occupied(
    name: PageRegionName,
    since: number,
    instance: ScreenInstance,
  ): boolean {
    const { visit, press } = this.slot(name);
    if (visit > since) return true;
    return (
      press !== undefined && press.at > since && press.instance !== instance
    );
  }

  /** Область говорит о непроверенном действии (D-UI-248). */
  doubted(name: PageRegionName): boolean {
    return this.slot(name).words.doubted;
  }

  /** Ожидающее подтверждение области. */
  pending(name: PageRegionName): PendingConfirm | undefined {
    return this.slot(name).words.confirm;
  }

  /** Куда ведёт исход `moved` на экран `screen` из области (без `from` — ссылка). */
  target(from: PageRegionName | undefined, screen: string): PageRegionName {
    const current =
      from === undefined ? undefined : this.slot(from).instance?.view().screen;
    return this.placements.target(from, current, screen);
  }

  /**
   * Начало открытия, синхронно: прежний экземпляр ушёл (`onLeft`), область в
   * `loading` с адресом и словами. Возвращает жетон для `place`.
   * `PageSameScreen` — тот же экран: `visit` прежний, и прежний экземпляр
   * закрыт сразу.
   */
  opening(
    name: PageRegionName,
    address: AddressJson,
    said?: PageSaid | PageSameScreen,
  ): number {
    const slot = this.slot(name);
    const repeated = said !== undefined && 'sameScreen' in said;
    if (repeated) this.release(slot);
    else {
      this.carry(name, slot);
      this.leave(slot);
    }
    slot.ticket = this.ticket();
    slot.loading = address;
    slot.last = address;
    slot.offline = !this.online;
    let words: PageWords;
    if (said !== undefined && 'sameScreen' in said) {
      words = said.sameScreen;
    } else {
      slot.visit = slot.ticket;
      words = PageWords.of(said, slot.ticket);
    }
    slot.words = slot.offline ? words.broken(slot.ticket) : words;
    this.publish(slot);
    return slot.ticket;
  }

  /**
   * Экземпляр открытия в область; жетон не последний — экземпляр закрыт,
   * область не тронута. `offline` — экземпляр открыт с контекстом прежнего
   * соединения: помечен, как без связи, до перечитывания.
   */
  place(
    name: PageRegionName,
    ticket: number,
    instance: ScreenInstance,
    offline = false,
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) {
      instance.close();
      return;
    }
    slot.loading = undefined;
    slot.instance = instance;
    slot.unlisten = instance.onChange(() => this.changed(slot));
    slot.offline = offline || !this.online;
    this.heard(slot);
    this.publish(slot);
  }

  /**
   * Открытие с жетоном отказало: область всё ещё грузится им — пуста;
   * вставшая или занятая другим открытием — не тронута.
   */
  failed(name: PageRegionName, ticket: number | undefined): void {
    const slot = this.slot(name);
    if (ticket === undefined || slot.ticket !== ticket) return;
    if (slot.loading !== undefined) this.drop(slot);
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
   * Восстановленный экземпляр встаёт на место прежнего: прежний закрыт, слова
   * — по прочитанному, затем `after`. Жетон не последний (переход во время
   * восстановления) — восстановленный закрыт, область не тронута.
   */
  replace(
    name: PageRegionName,
    ticket: number,
    instance: ScreenInstance,
    after: (words: PageWords) => PageWords = (words) => words,
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) {
      instance.close();
      return;
    }
    this.release(slot);
    slot.instance = instance;
    slot.unlisten = instance.onChange(() => this.changed(slot));
    slot.offline = !this.online;
    this.heard(slot, ticket);
    slot.words = after(slot.words);
    this.publish(slot);
  }

  /**
   * Прочитанное восстановлением с жетоном не показывается: прежний экземпляр
   * на месте, слова — по `after`.
   */
  resyncAborted(
    name: PageRegionName,
    ticket: number,
    after: (words: PageWords) => PageWords = (words) => words,
  ): void {
    const slot = this.slot(name);
    if (slot.ticket !== ticket) return;
    slot.resync = undefined;
    const words = after(slot.words);
    // Другого чтения этому слову не будет; без связи ждущих слов не бывает.
    slot.words = words.kept(this.ticket());
    this.publish(slot);
  }

  /** Вопрос задан после `since`. */
  asked(name: PageRegionName, since: number): boolean {
    return this.slot(name).words.asked(since);
  }

  /** Восстановление с жетоном не удалось: область всё ещё его — пуста. */
  resyncFailed(name: PageRegionName, ticket: number): void {
    const slot = this.slot(name);
    if (slot.ticket === ticket) this.drop(slot);
  }

  /** Связь пропала: каждая непустая область помечена до перечитывания. */
  disconnect(): void {
    this.online = false;
    for (const name of PAGE_REGIONS) {
      const slot = this.slot(name);
      if (slot.instance === undefined && slot.loading === undefined) {
        this.unchecked(slot);
        continue;
      }
      slot.offline = true;
      slot.words = slot.words.broken(this.ticket());
      this.publish(slot);
    }
  }

  /** Связь есть; пометки областей снимает их перечитывание или открытие. */
  connect(): void {
    this.online = true;
    for (const name of PAGE_REGIONS) {
      const slot = this.slot(name);
      if (slot.instance !== undefined || slot.loading !== undefined) continue;
      this.unchecked(slot);
    }
  }

  /**
   * Человек сменился: заметка, сомнение с «Проверить» и вопрос прежнего во
   * всех областях сняты.
   */
  forget(): void {
    for (const name of PAGE_REGIONS) {
      const slot = this.slot(name);
      if (slot.words === PageWords.NONE) continue;
      slot.words = PageWords.NONE;
      this.publish(slot);
    }
  }

  /** Область пуста: экземпляр ушёл, идущее открытие отменено, остаются слова. */
  clear(name: PageRegionName, said?: PageSaid): void {
    const slot = this.slot(name);
    this.carry(name, slot);
    this.leave(slot);
    slot.last = undefined;
    slot.ticket = this.ticket();
    slot.visit = slot.ticket;
    slot.words = PageWords.of(said, slot.ticket);
    this.publish(slot);
  }

  /** Исход действия, начатого в `gesture`, и что о нём сказать. */
  settled(name: PageRegionName, gesture: PageGesture, said?: PageSaid): void {
    const slot = this.slot(name);
    // Исход считается по всему сказанному о деле: строки, ушедшие из области, —
    // тоже. При живом чтении адреса они остаются на виду.
    const reading = slot.loading !== undefined && this.online;
    if (slot.last !== undefined && !reading) {
      slot.words = this.rows.take(name, slot.last).join(slot.words);
    }
    this.speak(name, (words, now) => words.settled(gesture, said, now));
  }

  /** Непроверенное об уходящем адресе — принявшему: ответа ещё не было. */
  private carry(name: PageRegionName, slot: RegionSlot): void {
    const { unproven } = slot.words;
    if (slot.last !== undefined && !unproven.empty)
      this.rows.put(name, slot.last, unproven);
  }

  /** Исход выбора, сделанного в `at`. */
  chosen(name: PageRegionName, at: number, said?: PageSaid): void {
    this.speak(name, (words, now) => words.chosen({ at }, said, now));
  }

  /** «Отмена» вопроса области. */
  declined(name: PageRegionName): void {
    this.speak(name, (words) => words.declined());
  }

  /** Слова не о жесте. */
  say(name: PageRegionName, said: PageSaid): void {
    this.speak(name, (words, now) => words.say({ ...said, at: now }));
  }

  /** «Повторить»: тот же экран и то, что о нём переносится (D-UI-249). */
  sameScreen(name: PageRegionName): PageSameScreen {
    return { sameScreen: this.slot(name).words.reopened(this.ticket()) };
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
      if (instance === undefined || slot.offline) continue;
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
    if (view?.status === 'refused' && !slot.offline) this.heard(slot);
    this.publish(slot);
  }

  private speak(
    name: PageRegionName,
    say: (words: PageWords, now: number) => PageWords,
  ): void {
    const slot = this.slot(name);
    const now = this.ticket();
    const words = say(slot.words, now);
    slot.words = slot.offline ? words.broken(now) : words;
    this.publish(slot);
  }

  /** Экрана нет: слова прежние, а сказать больше нечего — что не открылся. */
  private drop(slot: RegionSlot): void {
    this.release(slot);
    const now = this.ticket();
    slot.words = slot.words.unread(now);
    // Сначала слова уходят в строки, тогда «не открылось» — если других нет.
    this.arrange(slot);
    if (slot.words.note === undefined) {
      slot.words = slot.words.say({
        at: now,
        passing: true,
        note: PAGE_NOTES.failed,
      });
    }
    this.publish(slot);
  }

  /** Человек ушёл с экрана: начатое на нём ещё идёт. */
  private leave(slot: RegionSlot): void {
    this.release(slot, this.onLeft);
  }

  private release(
    slot: RegionSlot,
    dispose: (instance: ScreenInstance) => void = (instance) =>
      instance.close(),
  ): void {
    slot.unlisten?.();
    if (slot.instance !== undefined) dispose(slot.instance);
    slot.instance = undefined;
    slot.unlisten = undefined;
    slot.loading = undefined;
    slot.refresh = undefined;
    slot.resync = undefined;
    slot.offline = false;
    slot.held = undefined;
  }

  /** Пустую область связь меняет только «Проверить»: есть сомнение — сказать. */
  private unchecked(slot: RegionSlot): void {
    if (slot.words.doubted) this.publish(slot);
  }

  /**
   * Несделанное и непроверенное лежит в области, только когда её место слова
   * рисует (`drawsWords`), иначе — строками. Чтение адреса при связи не в
   * счёт: оно кончится экраном или отказом, и правило сработает там. Вставший
   * и нарисованный экран забирает строки о своём адресе, каким бы путём он ни
   * прочитался.
   */
  private arrange(slot: RegionSlot): void {
    const { last, loading } = slot;
    // Слот всегда одной из областей.
    const name = PAGE_REGIONS.find((each) => this.slot(each) === slot);
    if (last === undefined || name === undefined) return;
    const view = PageRegions.shown(slot);
    if (!drawsWords(PageRegions.stateOf(slot, view, this.online))) {
      const { unfinished } = slot.words;
      if (unfinished.empty || (loading !== undefined && this.online)) return;
      slot.words = slot.words.finished;
      this.rows.put(name, last, unfinished);
      return;
    }
    if (slot.instance === undefined || loading !== undefined) return;
    const words = this.rows.take(name, last);
    if (words.empty) return;
    slot.words = slot.words.join(words);
    // Отказ чтения закрывает лишь сомнения, что были до его начала.
    this.heard(slot, slot.ticket);
  }

  private publish(slot: RegionSlot): void {
    this.arrange(slot);
    const view = PageRegions.shown(slot);
    slot.cell.set(PageRegions.stateOf(slot, view, this.online));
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

  /**
   * Вопрос наружу — без меты, а у формы и без входа; ключ запроса — внутренним
   * путём.
   */
  private static question(pending: PendingConfirm): PageConfirm {
    const { action, label, description, input, form } = pending;
    const confirm = { action, label, description, ...(form ? {} : { input }) };
    const requestId = pending.meta?.requestId;
    if (requestId !== undefined) PageFormSent.ask(confirm, requestId);
    return confirm;
  }

  /** Вид — отказ чтения без ответа: экран не прочитан (D-UI-249). */
  private static lost(view: InstanceView): boolean {
    return view.status === 'refused' && view.refusal !== undefined
      ? RefusalText.unanswered(view.refusal)
      : false;
  }

  /** Тот же вид, где отказ чтения назван «Экран не открылся». */
  private static unopened(view: InstanceView): InstanceView {
    const { refusal } = view;
    return refusal === undefined
      ? view
      : { ...view, refusal: { ...refusal, text: PAGE_NOTES.failed } };
  }

  /** Слова — по прочитанному; отказ приложения — ответ на начатое в `since`. */
  private heard(slot: RegionSlot, since?: number): void {
    const view = slot.instance?.view();
    if (view === undefined) return;
    const now = this.ticket();
    if (view.status === 'ready') slot.words = slot.words.read(now);
    // Отказ «войди» — не ответ о деле: сомнение он не закрывает.
    else if (
      PageRegions.lost(view) ||
      view.refusal?.code === CoreErrors.UNAUTHORIZED.code
    )
      slot.words = slot.words.unread(now);
    else slot.words = slot.words.refused(now, since);
  }

  /**
   * Вид экземпляра для области. Ядро перечитывает экран на месте, и обрыв
   * посреди чтения оставляет тот же экземпляр в отказе — не ответе сервера:
   * пока данные области с прежнего соединения, показан последний готовый вид
   * (D-UI-241). Отказ, пришедший при живой связи, готовый вид забывает.
   */
  private static shown(slot: RegionSlot): InstanceView | undefined {
    const view = slot.instance?.view();
    if (view?.status === 'refused' && slot.offline && slot.held !== undefined) {
      return slot.held;
    }
    slot.held = view?.status === 'ready' ? view : undefined;
    return view;
  }

  /**
   * Новое значение состояния по слоту: только данные JSON. `offline` — у
   * непустой области с данными прежнего соединения, важнее прочего; за ним
   * `behind`: чтение по сигналу не ответило. Пока ядро повторяет, слов об
   * этом нет; кончило — заметка впереди слов о действии, а «Данные
   * обновились» рядом с ней не показывается.
   */
  private static stateOf(
    slot: RegionSlot,
    view: InstanceView | undefined,
    online: boolean,
  ): PageViewState {
    const { doubted, issues, confirm } = slot.words;
    const empty = slot.instance === undefined && slot.loading === undefined;
    const behind = slot.offline ? undefined : view?.behind;
    const stale =
      slot.offline && !empty
        ? 'offline'
        : behind === undefined
          ? slot.words.stale
          : 'behind';
    const waiting = behind === 'waiting';
    const note = waiting
      ? [
          slot.words.again ? undefined : PAGE_NOTES.behind,
          slot.words.unstale.note,
        ]
          .filter((said) => said !== undefined)
          .join(' ')
      : slot.words.note;
    // Без связи проверять нечем (D-UI-248).
    const check = doubted && !slot.offline && online;
    const marks = {
      refreshing: slot.refresh !== undefined || slot.resync !== undefined,
      ...(stale === undefined ? {} : { stale }),
      ...(note === undefined ? {} : { note }),
      ...(check ? { check: true as const } : {}),
      // Есть сомнение — кнопка одна: «Проверить» читает экран заново.
      ...(waiting && !check ? { catchUp: true as const } : {}),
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
          const lost = PageRegions.lost(view);
          const failed = lost ? { failed: true as const } : {};
          const { status, address } = view;
          // Отказ чтения под словами о деле — о чтении, а не о деле (D-UI-301).
          const shown =
            lost && note !== undefined ? PageRegions.unopened(view) : view;
          return { status, address, view: shown, ...marks, ...failed };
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
      words: PageWords.NONE,
      visit: 0,
      press: undefined,
      last: undefined,
      loading: undefined,
      ticket: 0,
      refresh: undefined,
      resync: undefined,
      offline: false,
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
