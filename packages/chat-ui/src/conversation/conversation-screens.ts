import type { Trace } from 'dmg-core';
import {
  type Address,
  type AddressCodec,
  type AddressJson,
  ExitTargets,
  FORM_TEXTS,
  type InstanceJson,
  type InstanceView,
  RefusalText,
  type ScreenInstance,
} from 'dmg-ui';
import type { SendOptions } from '../messenger/messenger.types';
import type { ComposedScreen, ScreenComposer } from '../view/screen-composer';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSpec,
  LiveScreenJson,
  Serial,
} from './conversation.types';
import type { ConversationLog } from './conversation-log';
import type { ConversationOutput } from './conversation-output';
import type { ConversationPath } from './conversation-path';
import type { ConversationReplies } from './conversation-replies';
import type { RefTable } from './ref-table';
import { ScreenFingerprint } from './screen-fingerprint';

/** Показанный вид и начальные значения полей ввода — строками для сверки. */
type Sight = { readonly composed: string; readonly inputs: string };

/**
 * Живой экран беседы: номер, экземпляр ядра, отпечаток показанного, страница
 * вариантов; в памяти — показ целиком (с отключёнными вариантами, которых в
 * отпечатке нет) и ревизия его ссылок: по ним перечитывание узнаёт прежний
 * вид (D-UI-175). После подъёма из снимка показа в памяти нет.
 */
type LiveScreen = {
  readonly serial: Serial;
  readonly instance: ScreenInstance;
  readonly unlisten: () => void;
  shown: string;
  page: number;
  seen?: Sight & { readonly revision: number };
  /**
   * След отправки, после отказа которой дело могло исполниться: перед
   * следующим показом экран читается заново. Новое чтение — новый `live`
   * без сомнения; в снимок идёт ключом `doubt` (D-UI-267).
   */
  doubt?: Doubt;
  /** Последняя ревизия, показанная под сомнением: её кнопки ведут к показу, а не к делу. */
  checked?: { readonly to: number; readonly unsure: boolean };
  /**
   * До этой ревизии включительно отправка под сомнением уже повторялась;
   * `unsure` — исход её дела неизвестен. В снимок идёт ключом `resent`.
   */
  resent?: { readonly to: number; readonly unsure: boolean };
  /** Экран, открытый заново проверкой: кнопки прежнего показаны под сомнением. */
  reopened?: Serial;
  /** Показанный вид несёт пометку «данные могли устареть»: свежий её снимет. */
  warned?: boolean;
  /**
   * Поднят из снимка, и вид разошёлся с показанным: номер строки человек
   * называет по прежнему списку. Снимает показ.
   */
  changed?: boolean;
  /** Чтение по сигналу молчало, и свежий вид с тех пор не показан. */
  silenced?: boolean;
  /** Последний показ — отказ `again`: пометка о несвежих данных к нему не идёт. */
  bare?: boolean;
  /** Заметка перед последним показанным видом (без пометки): показ по инициативе её не стирает. */
  note?: string;
};

/**
 * След дела, о котором показанное молчит; `unsure` — и исход его неизвестен;
 * `closed` — экземпляр закрыт выходом, перечитать им экран нечем; `repeat` —
 * отметку поставил вызов дела с `repeat` (D-UI-293).
 */
type Doubt = {
  readonly trace: Trace;
  readonly unsure: boolean;
  readonly closed?: boolean;
  readonly repeat?: true;
};

/**
 * Что сказать после дела: `said` — слова на случай, когда своих у экрана нет,
 * а сам он не прочитан; `unsure` — исход дела неизвестен.
 */
export type Deed = { readonly said?: string; readonly unsure: boolean };

/** Показанное живого экрана: отпечаток и страница вариантов. */
type ShownState = {
  readonly shown: string;
  readonly page: number;
};

/** Части беседы, на которых работает живой экран. */
type ScreensParts = {
  readonly spec: ConversationSpec;
  /** Вид → показ представления; «Назад» в вариантах — когда путь не пуст. */
  readonly composer: ScreenComposer;
  /** Кодек адреса набора приложения беседы — общий с ссылками на экран. */
  readonly codec: AddressCodec;
  /** Путь переходов беседы: экраны решают, когда он растёт, снимается и сбрасывается. */
  readonly path: ConversationPath;
  readonly replies: ConversationReplies;
  /** Живое место: показ вида, заметки, реакции на нажатие. */
  readonly output: ConversationOutput;
  readonly refs: RefTable;
  /** Лог беседы: цель исхода по данным выхода не собрана. */
  readonly log: ConversationLog;
  /** Экземпляр перечитан по событию: беседа ставит показ в свою очередь. */
  readonly refreshed: (instance: ScreenInstance) => void;
  /** Вид экрана снимка совпал с показанным: ревизия `to` вместо прежней — для черновика беседы. */
  readonly rebased: (serial: Serial, from: number, to: number) => void;
  /** Живой мастер спрошен заново; мастера нет — false. */
  readonly asked: () => Promise<boolean>;
  /** Есть черновик над экраном: перечитывание показывает вид, мастер сверяет сам. */
  readonly drafts: (serial: Serial) => boolean;
  /** Экран — разговор (`talk`): его текст перед видом в снимок не идёт. */
  readonly talks: (screen: string | undefined) => boolean;
};

/**
 * Живой экран беседы (D-UI-46): открытие и восстановление экземпляра ядра,
 * путь переходов и «Назад», сборка показа вида в живое место, номера
 * экранов. Экран снимка поднимается лениво, на первом сигнале: отпечаток вида
 * совпал с показанным — ссылки экрана переходят на ревизию восстановленного.
 */
export class ConversationScreens {
  private readonly parts: ScreensParts;
  private readonly codec: AddressCodec;
  /** Цели выходов сторис приложения: решает ядро, беседа исполняет. */
  private readonly targets: ExitTargets;
  private live: LiveScreen | undefined;
  private pending: LiveScreenJson | undefined;
  private serial: Serial;

  constructor(parts: ScreensParts, serial: Serial, pending?: LiveScreenJson) {
    this.parts = parts;
    this.codec = parts.codec;
    this.targets = ExitTargets.of(parts.spec.app);
    this.serial = serial;
    this.pending = pending;
  }

  /** Номер и экземпляр живого экрана; экрана нет — `undefined`. */
  current():
    | { readonly serial: Serial; readonly instance: ScreenInstance }
    | undefined {
    return this.live;
  }

  /** Живой экран с номером `serial`; чужой — «Эта кнопка устарела.», ядро не вызывается. */
  async onScreen(
    serial: Serial,
  ): Promise<
    { readonly serial: Serial; readonly instance: ScreenInstance } | undefined
  > {
    const live = this.live;
    if (live !== undefined && live.serial === serial) return live;
    if (!(await this.reshown())) await this.parts.output.closed();
    return undefined;
  }

  /** Последний выданный номер экрана и черновика. */
  last(): Serial {
    return this.serial;
  }

  /** Следующий номер беседы — для черновика: экраны и черновики нумеруются одним счётчиком. */
  issue(): Serial {
    this.serial += 1;
    return this.serial;
  }

  /** Номер живого экрана или ещё не поднятого экрана снимка. */
  shownSerial(): Serial | undefined {
    return (this.live ?? this.pending)?.serial;
  }

  /**
   * Экран снимка — через `restore` ядра и отпечаток; нет снимка — true,
   * не восстановлен — false (заметку о потере даёт беседа — после фразы о
   * прерванном вводе).
   */
  async wake(trace: Trace): Promise<boolean> {
    const pending = this.pending;
    if (pending === undefined) return true;
    // Бросок порта до ответа ядра экран снимка не снимает: следующий сигнал пробует снова.
    const restored = await this.restore(pending.instance, trace);
    if (restored === undefined) {
      this.pending = undefined;
      return false;
    }
    const view = restored.view();
    let shown: string;
    try {
      shown = await ScreenFingerprint.of(this.compose(view).messages);
    } catch (error) {
      // Дефект представления экран снимка не снимает: экземпляр закрыт, следующий сигнал пробует снова.
      restored.close();
      throw error;
    }
    this.pending = undefined;
    if (shown === pending.shown) {
      const from = view.revision - 1;
      this.parts.refs.rebase(pending.serial, from, view.revision);
      this.parts.rebased(pending.serial, from, view.revision);
    }
    this.attach(restored, pending.serial, pending);
    if (this.live !== undefined) {
      this.live.changed = shown !== pending.shown;
      if (pending.doubt !== undefined) {
        this.live.doubt = { trace, ...pending.doubt };
      }
      this.live.resent = pending.resent;
    }
    return true;
  }

  /** «Назад» уводит с экрана: путь не пуст. */
  canBack(): boolean {
    return !this.parts.path.empty();
  }

  /**
   * «Назад»: верхний элемент пути через `restore` — новый живой экран без
   * записи в путь; путь пуст — живой экран снова. Элемент снимается, когда
   * `restore` ответил: бросок порта путь не трогает. Не восстановился —
   * заметка и вход home, нижние элементы не пробуются.
   */
  async back(trace: Trace): Promise<void> {
    const step = this.parts.path.top();
    if (step === undefined) await this.show();
    else await this.stepBack(step, trace);
  }

  /**
   * Выход сторис с экрана `screen` (id), не принятый приёмником: цель решает
   * ядро (`ExitTargets`, D-UI-96) по выходу и его данным `data`, беседа
   * исполняет; `lead` — текст выхода перед видом одним показом; экрана нет в
   * наборе — `back`. `back` — верх пути с перечитыванием, путь пуст — вход
   * home; адрес по данным выхода не собран — `back` и запись в лог без
   * данных; `home` — вход home, путь сброшен; адрес (и собранный по данным) —
   * экран заново, без записи в путь, экран из пути обрезает путь до себя.
   */
  async exited(
    screen: string,
    exit: string,
    data: unknown,
    trace: Trace,
    lead: string | undefined,
  ): Promise<void> {
    const target = this.targets.find(screen, exit, data);
    this.quote(lead);
    switch (target.kind) {
      case 'back': {
        if (target.unresolved === true) this.parts.log.exitUnresolved();
        const step = this.parts.path.top();
        if (step === undefined) await this.home(trace, lead);
        else await this.stepBack(step, trace, lead);
        return;
      }
      case 'home':
        await this.home(trace, lead);
        return;
      case 'at': {
        const instance = await this.start(target.address, trace);
        this.parts.path.cut(this.codec.encode(target.address).screen);
        await this.present(instance, lead);
        return;
      }
      default: {
        const unknownKind: never = target;
        throw new Error(
          `Conversation: неизвестная цель выхода ${(unknownKind as { readonly kind: string }).kind}`,
        );
      }
    }
  }

  /**
   * Шаг назад по пути: элемент `step` (верх пути) через `restore`, снимается,
   * когда `restore` ответил. Не восстановился — заметка и вход home.
   */
  private async stepBack(
    step: unknown,
    trace: Trace,
    lead?: string,
  ): Promise<void> {
    const restored = await this.restore(step, trace);
    this.parts.path.pop();
    if (restored === undefined) {
      await this.parts.output.note(CONVERSATION_TEXTS.notRestored);
      await this.home(trace, lead);
      return;
    }
    this.replace(restored);
    await this.show(lead);
  }

  /**
   * Адрес из внешних данных (исход `moved`, ссылка): уход по пути, когда
   * экземпляр открыт, — до показа, чтобы «Назад» был в первом показе; бросок
   * порта путь не трогает. Не декодирован — заметка и вход home. `lead` —
   * заметка экрана перед видом (D-UI-175). Своей заметки нет, а чтение нового
   * экрана молчит — над его отказом `over`, слова о деле.
   */
  async openJson(
    json: AddressJson,
    trace: Trace,
    lead?: string,
    over?: string,
  ): Promise<void> {
    this.quote(lead);
    const address = this.codec.decode(json);
    if (!address.ok) {
      await this.parts.output.note(CONVERSATION_TEXTS.notRestored);
      await this.home(trace, lead);
      return;
    }
    const instance = await this.start(address.value, trace);
    const live = this.live;
    if (live !== undefined) {
      this.parts.path.leave(live.instance.snapshot(), json.screen);
    }
    const { refusal } = instance.view();
    const unread = refusal !== undefined && RefusalText.unanswered(refusal);
    await this.present(instance, lead ?? (unread ? over : undefined));
  }

  /** Вход приложения: путь сброшен. */
  async enter(address: Address, trace: Trace): Promise<void> {
    this.parts.path.reset();
    await this.open(address, trace);
  }

  /**
   * Вход с текстом: путь сброшен, экран открыт и живой, показа нет. Отпечаток
   * посчитан, как при показе: по нему после перезапуска оживают ссылки
   * подтверждения.
   */
  async enterUnshown(address: Address, trace: Trace): Promise<void> {
    this.parts.path.reset();
    const instance = await this.start(address, trace);
    this.replace(instance);
    this.parts.output.lapse();
    const live = this.live;
    if (live === undefined) return;
    const view = instance.view();
    const composed = this.compose(view);
    live.shown = await ScreenFingerprint.of(composed.messages);
  }

  /** Вход «в начало», путь сброшен; `lead` — текст перед видом входа (выход сторис). */
  async home(trace: Trace, lead?: string): Promise<void> {
    const { app, home } = this.parts.spec;
    const entry = app.entries[home];
    if (entry === undefined) {
      throw new Error(
        `Conversation: у приложения ${app.name} нет входа ${home}`,
      );
    }
    this.parts.path.reset();
    await this.open(entry.address, trace, lead);
  }

  /** Новый живой экран по адресу; путь не трогает — это дело вызывающего. */
  private async open(
    address: Address,
    trace: Trace,
    lead?: string,
  ): Promise<void> {
    await this.present(await this.start(address, trace), lead);
  }

  /** Экземпляр ядра по адресу; живой экран и путь не трогает. */
  private async start(address: Address, trace: Trace): Promise<ScreenInstance> {
    const { runtime, contexts } = this.parts.spec;
    return runtime.open(address, {
      context: await contexts.context(trace),
      trace: trace.toJSON(),
    });
  }

  /** Открытый экземпляр — живой экран, его вид в живое место; `lead` — заметка перед видом. */
  private async present(
    instance: ScreenInstance,
    lead?: string,
  ): Promise<void> {
    this.replace(instance);
    await this.show(lead);
  }

  /** Заметка перед видом цели с живого экрана-разговора — в снимок не идёт. */
  private quote(lead: string | undefined): void {
    const screen = this.live?.instance.view().screen;
    if (lead !== undefined && this.parts.talks(screen)) {
      this.parts.output.quote();
    }
  }

  /** Есть что нажать под видом живого экрана: вариант или кнопка-ссылка. */
  pressable(): boolean {
    const view = this.live?.instance.view();
    if (view === undefined) return false;
    const last = this.compose(view).messages.at(-1);
    return (last?.options.length ?? 0) + (last?.links?.length ?? 0) > 0;
  }

  /**
   * Ответ на текст, который экран не принял (D-UI-228): экран стоит в чате —
   * заметкой, сам он не меняется; иначе — вид с ответом первым абзацем.
   */
  async decline(answer: string): Promise<void> {
    const { output } = this.parts;
    if (output.stands()) await output.note(answer);
    else await this.show(answer);
  }

  /**
   * Показанное не отвечает, что с делом: оно могло исполниться. `unsure` —
   * исход неизвестен; отказ «уже исполнено» его знает. `closed` — экран
   * уходит выходом: экземпляр уже закрыт.
   */
  doubt(trace: Trace, unsure: boolean, closed = false): void {
    if (this.live === undefined) return;
    this.live.doubt = { trace, unsure, closed };
    // Заметка прежнего показа — не об этом деле.
    this.live.note = undefined;
  }

  /**
   * Дело живого экрана: на время вызова экран под сомнением, и узел пишет это
   * в снимок — упавший посреди дела процесс после подъёма проверяет, а не
   * исполняет второй раз. Ответ возвращает прежнее сомнение, бросок оставляет.
   * У дела с `repeat` (D-UI-293) после подъёма проверка без слов о
   * неизвестном исходе — если его не оставило прежнее дело.
   */
  async during<T>(
    trace: Trace,
    repeat: boolean,
    run: () => Promise<T>,
  ): Promise<T> {
    const live = this.live;
    if (live === undefined) return run();
    const prior = live.doubt;
    const unsure = !repeat || prior?.unsure === true;
    live.doubt = repeat ? { trace, unsure, repeat: true } : { trace, unsure };
    await this.parts.spec.begun?.();
    const result = await run();
    live.doubt = prior;
    return result;
  }

  /** Под сомнением экран именно этого адреса. */
  doubts(address: Address): boolean {
    const live = this.live;
    if (live?.doubt === undefined) return false;
    return (
      JSON.stringify(live.instance.view().address) ===
      JSON.stringify(this.codec.encode(address))
    );
  }

  /** Живой экран под сомнением: после отказа отправки он ещё не перечитан. */
  doubted(): boolean {
    return this.live?.doubt !== undefined;
  }

  /**
   * Кнопка отправки `ref` показана до того, как отправку под сомнением
   * повторили: её нажали вместе с повторённой, и это не новое дело.
   */
  repeats(ref: string): boolean {
    const resent = this.live?.resent?.to;
    const entry = this.parts.refs.entry(ref);
    if (resent === undefined || entry === undefined) return false;
    return 'revision' in entry && (entry.revision ?? resent + 1) <= resent;
  }

  /** Отметку сомнения поставил вызов дела с `repeat`. */
  doubtedByRepeat(): boolean {
    return this.live?.doubt?.repeat === true;
  }

  /** Исход дела, о котором экран под сомнением или был, неизвестен. */
  unsureDeed(): boolean {
    const { doubt, checked, resent } = this.live ?? {};
    return (doubt ?? checked ?? resent)?.unsure === true;
  }

  /**
   * Вид живого экрана в живое место; `lead` — заметка перед видом. Экран под
   * сомнением сначала читается заново: прежние данные свежими не подаются.
   * Не догнавший сигнал (`behind`) перечитывается на месте; не ответило и
   * теперь — прежний вид с предупреждением. `repeat` — `lead` уже звучал.
   */
  async show(lead?: string, send?: SendOptions, repeat = false): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    if (live.doubt !== undefined) {
      // Слова о деле переживают и показ без своей заметки: «Ещё», «Нет».
      const said = lead ?? live.note;
      await this.recheck(live, live.doubt);
      await this.deliver(live, said, said, send);
      return;
    }
    if (live.instance.view().behind !== undefined) {
      await live.instance.catchUp();
    }
    // Слова недошедшего вида несёт и показ без своих: «Нет», «Ещё».
    const words = this.parts.output.unseenView() ? live.note : undefined;
    await this.display(live, lead ?? words, send, repeat);
  }

  /**
   * Отказ `again` (D-UI-293): слова над прежним видом одной строкой — без
   * чтения и без строки о несвежих данных: нажатие исполнит дело.
   */
  async again(lead: string): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    // Сомнение от прежнего дела этот отказ не снимает.
    if (live.doubt !== undefined) return this.show(lead);
    await this.display(live, lead, undefined, false, true);
  }

  /**
   * Последний показ не дошёл: жест по тому, чего человек не видел, не
   * исполняется и на него не отвечают — сначала приходит нынешний шаг или вид
   * (D-UI-268). `true` — пришёл он вместо исполнения или ответа.
   */
  async reshown(): Promise<boolean> {
    const live = this.live;
    if (live === undefined || !this.parts.output.missed()) return false;
    if (await this.parts.asked()) return true;
    await this.show(ConversationScreens.answer(live.doubt?.unsure === true));
    return true;
  }

  /**
   * `reshown` и `outdated` для набранного текста: на разговоре вопрос отвечают
   * сразу, на прочем экране текст — не ответ на то, чего человек не видел.
   */
  async unseen(): Promise<boolean> {
    const screen = this.live?.instance.view().screen;
    if (this.parts.talks(screen)) return false;
    return (await this.reshown()) || (await this.outdated());
  }

  /**
   * Жест по виду, которого на экране уже нет (номер строки, набранный текст,
   * дело вместо «Назад», конец разговора): вместо дела — нынешний вид, повтор
   * исполняет. Под сомнением ответит проверка. При живом вводе приходит его
   * шаг, а признак остаётся: вида человек ещё не видел.
   */
  async outdated(): Promise<boolean> {
    const live = this.live;
    if (live?.changed !== true || live.doubt !== undefined) return false;
    if (await this.parts.asked()) return true;
    await this.show(CONVERSATION_TEXTS.stale);
    return true;
  }

  /**
   * Вместо отговорки кнопке мёртвого шага — нынешний вид. Под сомнением —
   * проверка; чтение при подъёме молчало — экран открывается заново.
   */
  async revive(trace: Trace): Promise<void> {
    const live = this.live;
    if (live === undefined) {
      return this.parts.output.react(CONVERSATION_TEXTS.unavailable);
    }
    if (live.doubt !== undefined) return this.verify(live, live.doubt);
    const { refusal } = live.instance.view();
    if (refusal !== undefined && RefusalText.unanswered(refusal)) {
      return this.reopen(live, { trace, unsure: false });
    }
    await this.show(CONVERSATION_TEXTS.stale);
  }

  /**
   * Перечитать экран под сомнением на месте. Ответ — сомнение снято, черновик
   * на новой ревизии; ссылки прежнего показа остаются на старой: нажатие,
   * посланное до ответа, дела не исполнит. Молчание — вид, его кнопки и
   * сомнение прежние, повторяет ядро.
   */
  private async recheck(live: LiveScreen, doubt: Doubt): Promise<void> {
    if (doubt.closed === true) return;
    const { revision: from, behind } = live.instance.view();
    // Повтор ядра уже читает — дождаться его, а не читать следом второй раз.
    await (behind === undefined
      ? live.instance.refresh({ trace: doubt.trace.toJSON() })
      : live.instance.catchUp());
    const view = live.instance.view();
    if (view.behind !== undefined) return;
    this.settleDoubt(live, from);
    this.parts.rebased(live.serial, from, view.revision);
  }

  /**
   * Экран под сомнением прочитан: сомнение снято, а кнопки ревизий по `to`
   * включительно и впредь ведут к показу, а не к делу.
   */
  private settleDoubt(live: LiveScreen, to: number): void {
    if (live.doubt === undefined) return;
    live.checked = { to, unsure: live.doubt.unsure };
    live.doubt = undefined;
  }

  /**
   * Позднее нажатие на кнопку `ref` нельзя перенести на новый вид: она
   * показана под сомнением, и перенос исполнил бы дело без проверки.
   */
  distrusts(ref: string): boolean {
    // Кнопка могла быть видна, когда новый показ не дошёл (D-UI-268).
    if (this.parts.output.stranded(ref)) return true;
    const live = this.live;
    const entry = this.parts.refs.entry(ref);
    if (entry === undefined) return false;
    if (!('revision' in entry && 'screen' in entry)) return false;
    if (entry.screen === live?.reopened) return true;
    return (
      entry.screen === live?.serial &&
      entry.revision <= (live.checked?.to ?? Number.NEGATIVE_INFINITY)
    );
  }

  /** «Экран обновился.» в ответ на проверку; исход был неизвестен — и что с этим делать. */
  private static answer(unsure: boolean): string {
    return unsure ? CONVERSATION_TEXTS.checked : CONVERSATION_TEXTS.stale;
  }

  /**
   * Жест на экране под сомнением — проверка, а не дело: отправленное могло
   * исполниться. Прочитано — свежий вид с «Экран обновился.»; молчит — ответ
   * на нажатие, экран на месте.
   */
  private async verify(live: LiveScreen, doubt: Doubt): Promise<void> {
    if (doubt.closed === true) return this.reopen(live, doubt);
    const said = live.note;
    await this.recheck(live, doubt);
    if (live.doubt === undefined) {
      await this.deliver(live, ConversationScreens.answer(doubt.unsure), said);
    } else await this.parts.output.react(CONVERSATION_TEXTS.notReread);
  }

  /**
   * Проверка после выхода, цель которого не встала: адрес экрана открывается
   * заново. Чтение не ответило — прежний вид и сомнение на месте.
   */
  private async reopen(live: LiveScreen, doubt: Doubt): Promise<void> {
    const address = this.codec.decode(live.instance.snapshot().address);
    if (!address.ok) return this.home(doubt.trace);
    const instance = await this.start(address.value, doubt.trace);
    const { refusal } = instance.view();
    if (refusal !== undefined && RefusalText.unanswered(refusal)) {
      instance.close();
      await this.parts.output.react(CONVERSATION_TEXTS.notReread);
      return;
    }
    await this.present(instance, ConversationScreens.answer(doubt.unsure));
    if (this.live !== undefined) this.live.reopened = live.serial;
  }

  /** Показ после перечитывания под сомнением; бросил — выход со словами о деле `said`. */
  private async deliver(
    live: LiveScreen,
    lead: string | undefined,
    said: string | undefined,
    send?: SendOptions,
  ): Promise<void> {
    try {
      await this.display(live, lead, send);
    } catch (error) {
      await this.lost(said);
      throw error;
    }
  }

  /**
   * Вид под жестом, который исполнит действие: несвежий сначала догоняется.
   * Ответ — ревизия, с которой исполнить жест ревизии `revision`: та же, а у
   * прежде текущей при том же виде — новая. Вид стал другим или отказ —
   * показ «Экран обновился.» и `undefined`. Чтение не ответило — жест
   * исполняется по прежнему виду.
   */
  async actual(revision: number): Promise<number | undefined> {
    const live = this.live;
    if (live?.doubt !== undefined) {
      await this.verify(live, live.doubt);
      return undefined;
    }
    // Кнопка показана под сомнением, а экран ожил без неё: обещан показ.
    const checked = live?.checked;
    if (checked !== undefined && revision <= checked.to) {
      await this.show(ConversationScreens.answer(checked.unsure));
      return undefined;
    }
    const view = live?.instance.view();
    if (live === undefined || view?.behind === undefined) return revision;
    const outcome = await this.caughtUp(live);
    if (outcome === 'changed') {
      await this.show(CONVERSATION_TEXTS.stale);
      return undefined;
    }
    return outcome === 'same' && revision === view.revision
      ? live.instance.view().revision
      : revision;
  }

  /**
   * Перед отправкой набранного: несвежий вид догоняется. Вид стал другим —
   * ответит исполнитель по прежней ревизии; вместо экрана встал отказ —
   * показ и `false`.
   */
  async ahead(): Promise<boolean> {
    const live = this.live;
    if (live?.instance.view().behind === undefined) return true;
    await this.caughtUp(live);
    if (live.instance.view().status === 'ready') return true;
    await this.show(CONVERSATION_TEXTS.stale);
    return false;
  }

  /**
   * Свободный текст основному действию: на разговоре вопрос уходит на свежем
   * виде, на прочем экране это жест по показанному (`actual`). `false` — не
   * отправлять.
   */
  async typed(): Promise<boolean> {
    const view = this.live?.instance.view();
    if (view === undefined) return true;
    return this.parts.talks(view.screen) && !this.doubted()
      ? this.ahead()
      : (await this.actual(view.revision)) !== undefined;
  }

  /**
   * Догнать несвежий вид вместе с чтением по сигналу, пришедшему во время
   * него: не прочитано; прочитано то же — показ и начальные значения полей,
   * ссылки и черновик переведены на новую ревизию; прочитано другое.
   */
  private async caughtUp(
    live: LiveScreen,
  ): Promise<'unread' | 'same' | 'changed'> {
    const view = live.instance.view();
    const before = live.seen ?? this.sight(view);
    await live.instance.catchUp();
    await live.instance.settled();
    const fresh = live.instance.view();
    if (fresh.revision === view.revision) return 'unread';
    // Начальные значения полей важны только набранному: без черновика чужое скрытое
    // значение жесту не помеха — ввод, открытый нажатием, берёт их из свежего вида.
    const same = this.parts.drafts(live.serial)
      ? this.unchanged(fresh, before)
      : JSON.stringify(this.compose(fresh)) === before.composed;
    if (!same) return 'changed';
    this.move(live, view.revision, fresh);
    return 'same';
  }

  /** Что человек видит и с чем открывает ввод: показ и начальные значения полей. */
  private sight(view: InstanceView): Sight {
    return {
      composed: JSON.stringify(this.compose(view)),
      inputs: JSON.stringify([
        view.actions.map(({ fields, editing }) => [fields, editing]),
        view.locals.map(({ fields }) => fields),
      ]),
    };
  }

  private unchanged(view: InstanceView, seen: Sight): boolean {
    const now = this.sight(view);
    return now.composed === seen.composed && now.inputs === seen.inputs;
  }

  /** Тот же вид на новой ревизии: ссылки экрана и черновик переходят на неё. */
  private move(live: LiveScreen, from: number, view: InstanceView): void {
    const to = view.revision;
    if (from === to) return;
    this.parts.refs.rebase(live.serial, from, to);
    this.parts.rebased(live.serial, from, to);
    if (live.seen?.revision === from) {
      // Снимок — свежий: с ним сверится ввод, начатый после.
      live.seen = { ...this.sight(view), revision: to };
    }
  }

  /**
   * Вид экземпляра в живое место как есть, без чтения. `bare` — без строки о
   * несвежих данных.
   */
  private async display(
    live: LiveScreen,
    note?: string,
    send?: SendOptions,
    repeat = false,
    bare = false,
  ): Promise<void> {
    live.changed = false;
    const view = live.instance.view();
    const composed = this.compose(view);
    // Прежние слова человек не получил: они важнее «Экран обновился.».
    const unread = this.parts.output.unseenView();
    const asked =
      note === CONVERSATION_TEXTS.stale && unread ? (live.note ?? note) : note;
    const behind =
      view.behind === undefined || bare ? undefined : CONVERSATION_TEXTS.behind;
    // Нажатие проверит, а не исполнит: совет о неизвестном исходе — один.
    const checks =
      live.doubt !== undefined && ConversationScreens.checks(composed);
    // «Экран обновился.» под пометкой противоречит ей: нажата прежняя кнопка.
    const fresh =
      asked === CONVERSATION_TEXTS.stale ||
      asked === CONVERSATION_TEXTS.checked;
    // И над отказом чтения: прочитать не вышло — ничего не обновилось.
    const failed =
      view.refusal !== undefined && RefusalText.unanswered(view.refusal);
    const said =
      behind !== undefined && fresh
        ? this.parts.output.unknownRefText()
        : failed && fresh
          ? undefined
          : asked;
    const above = (line: string | undefined) =>
      behind !== undefined &&
      checks &&
      line === `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`
        ? CONVERSATION_TEXTS.unsurePress
        : [line, behind].filter((part) => part !== undefined).join('\n\n') ||
          undefined;
    // Прежнюю заметку несёт только правка на месте: новым сообщением она
    // прозвучала бы снова.
    const dropped =
      repeat &&
      !unread &&
      !this.parts.output.inPlace(
        this.parts.replies.size(composed, above(said)),
      );
    const told = dropped ? undefined : said;
    // Ответ на нажатие в следующие показы не переносится.
    const answer = fresh || told === this.parts.output.unknownRefText();
    const kept = answer ? undefined : told;
    const lead = above(told);
    // Отказ чтения под словами о деле — о чтении, а не о деле (D-UI-301).
    const messages = this.parts.replies.screen(
      said === undefined ? composed : this.compose(this.unopened(view)),
      view,
      live.serial,
      lead,
      live.page,
    );
    live.shown = await ScreenFingerprint.of(composed.messages);
    live.silenced = view.behind !== undefined;
    live.bare = bare;
    // Показ целиком — только доставленный: недоставку исправит следующее
    // перечитывание и с прежним видом.
    live.seen = undefined;
    // До отправки: недошедшие слова повторит следующий показ.
    live.note = kept;
    const delivered = await this.parts.output.view(
      live.serial,
      messages,
      composed.history,
      send,
    );
    if (delivered) {
      live.warned = behind !== undefined;
      live.seen = { ...this.sight(view), revision: view.revision };
    }
  }

  /** Есть кнопка, которой экран проверяют: «Назад», справка и ссылки уводят. */
  private static checks(composed: ComposedScreen): boolean {
    return composed.messages.some(({ options }) =>
      options.some(
        ({ kind }) => kind === 'action' || kind === 'row' || kind === 'local',
      ),
    );
  }

  /** Страница вариантов живого экрана `serial` («Ещё»); чужой экран — «Эта кнопка устарела.». */
  async turn(serial: Serial, page: number): Promise<void> {
    const live = this.live;
    if (live === undefined || live.serial !== serial) {
      if (!(await this.reshown())) await this.parts.output.closed();
      return;
    }
    live.page = page;
    await this.show();
  }

  /**
   * Перечитанный экземпляр ещё живой — его вид по инициативе. Вид не
   * изменился (показ равен доставленному, с отключёнными вариантами) — не
   * показывается: текст перед видом (заметка экрана, отказ) и вопрос
   * подтверждения остаются, ссылки переходят на новую ревизию, как при
   * `wake` (D-UI-175). С черновиком над экраном — показ,
   * как прежде: свежие значения формы сверяет мастер (D-UI-136). Чтение не
   * ответило: пока ядро повторяет — молчим, повторы кончились — тот же вид с
   * пометкой, тихо, один раз и не поверх шага (мастер, подтверждение). Свежий
   * вид с прежними данными пометку снимает, заметку перед видом оставляет.
   */
  async refreshed(instance: ScreenInstance): Promise<void> {
    const live = this.live;
    if (live?.instance !== instance) return;
    const view = instance.view();
    const drafts = this.parts.drafts(live.serial);
    const asking = this.asking();
    if (view.behind !== undefined) {
      live.silenced = true;
      const silent =
        view.behind === 'retrying' ||
        live.warned === true ||
        live.bare === true ||
        drafts ||
        asking;
      if (!silent) {
        const send = { initiative: true, silent: true } as const;
        await this.display(live, live.note, send, true);
      }
      return;
    }
    const seen = live.seen;
    // Жест уже догнал этот вид (`actual`): шаг, открытый им, не затирается.
    if (seen?.revision === view.revision && (drafts || asking)) return;
    // Черновик молча переходит на новую ревизию только за удачным повтором:
    // иначе свежие значения сверяет мастер по показу (D-UI-136). Без
    // черновика начальные значения полей никому не нужны: сверяется показ.
    const same =
      seen !== undefined &&
      (drafts
        ? live.silenced === true && this.unchanged(view, seen)
        : JSON.stringify(this.compose(view)) === seen.composed);
    live.silenced = false;
    // Под стоящим вопросом или шагом пометки нет — снимать нечего.
    const covered = asking || (drafts && this.parts.output.stepped());
    // Черновик и ссылки переходят на тот же вид, даже если он показан заново ради пометки.
    if (same) this.move(live, seen.revision, view);
    if (same && (live.warned !== true || covered)) return;
    // Шага человек не видел: приходит он, а не вид поверх него.
    if (this.parts.output.missed() && drafts && (await this.parts.asked())) {
      return;
    }
    // Вид другой — прочитанные слова о деле к нему не относятся.
    const kept = same || this.parts.output.unseenView();
    const note = kept ? live.note : undefined;
    if (!kept) live.note = undefined;
    await this.show(note, { initiative: true }, true);
  }

  /**
   * В живом месте стоит вопрос подтверждения: у него есть ссылка «Да/Нет».
   * Судим по ссылкам сообщения, а не по памяти процесса — верно и после
   * подъёма. Шаг мастера знает `drafts`.
   */
  private asking(): boolean {
    return this.parts.output.refs().some((ref) => {
      const entry = this.parts.refs.entry(ref);
      return entry?.kind === 'confirm' && entry.screen === this.live?.serial;
    });
  }

  /** Снимок экземпляра живого экрана. */
  instance(): InstanceJson | undefined {
    return this.live?.instance.snapshot();
  }

  /**
   * Перечитывание живого экрана после конфликта версий (D-UI-136) на месте:
   * ссылки и черновик беседы переходят на новую ревизию. Не ответило —
   * `undefined`, экран прежний. Вид не показывается.
   */
  async renewed(trace: Trace): Promise<InstanceView | undefined> {
    const live = this.live;
    if (live === undefined) return undefined;
    const from = live.instance.view().revision;
    await live.instance.refresh({ trace: trace.toJSON() });
    const view = live.instance.view();
    if (view.behind !== undefined) return undefined;
    live.shown = await ScreenFingerprint.of(this.compose(view).messages);
    // Свежий вид уже учтён: своё же чтение показа по инициативе не даёт.
    live.seen = { ...this.sight(view), revision: view.revision };
    // Под сомнением кнопки прежнего показа на новую ревизию не переводятся.
    if (live.doubt === undefined) {
      this.parts.refs.rebase(live.serial, from, view.revision);
    } else {
      this.settleDoubt(live, from);
      live.resent = { to: from, unsure: live.checked?.unsure === true };
    }
    this.parts.rebased(live.serial, from, view.revision);
    return view;
  }

  /**
   * Действие оставило экран на месте, его перечитало ядро: сомнение снято,
   * читать ещё раз нечего. Чтение не ответило — вид прежний и под сомнением:
   * нажатие по нему проверяет, а не исполняет дело второй раз. `said` — слова
   * на этот случай, когда своих у экрана нет.
   */
  async acted(
    trace: Trace,
    lead: string | undefined,
    { said, unsure }: Deed,
  ): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    if (live.instance.view().behind !== undefined) {
      await this.unread(trace, lead ?? said, unsure);
      return;
    }
    live.doubt = undefined;
    await this.display(live, lead);
  }

  /** Экран после дела прочитать не вышло: прежний вид под сомнением. */
  async unread(trace: Trace, lead?: string, unsure = false): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    live.doubt = { trace, unsure };
    await this.display(live, lead);
  }

  /**
   * Перечитывание под сомнением бросило. Мастер жив — его шаг на месте,
   * сказана только заметка `lead`. Мастера нет — кнопок, по которым идти
   * дальше, могло не остаться: выход, как при отказе чтения.
   */
  private async lost(lead: string | undefined): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    if (this.parts.drafts(live.serial)) {
      if (lead !== undefined) await this.parts.output.note(lead);
      return;
    }
    const view: InstanceView = {
      ...live.instance.view(),
      status: 'refused',
      refusal: new RefusalText([]).defect(),
    };
    live.seen = undefined;
    const shown = lead === undefined ? view : this.unopened(view);
    await this.parts.output.view(
      live.serial,
      this.parts.replies.screen(
        this.compose(shown),
        view,
        live.serial,
        lead,
        0,
      ),
      undefined,
    );
  }

  /** Для снимка беседы: живой экран или ещё не поднятый экран снимка; место — от живого места. */
  toJSON(): LiveScreenJson | undefined {
    const live = this.live;
    const place = this.parts.output.toJSON();
    if (live === undefined) {
      const pending = this.pending;
      if (pending === undefined) return undefined;
      const { serial, instance, shown, page, doubt, resent } = pending;
      return {
        serial,
        instance,
        shown,
        page,
        ...(doubt === undefined ? {} : { doubt }),
        ...(resent === undefined ? {} : { resent }),
        ...place,
      };
    }
    return {
      serial: live.serial,
      instance: live.instance.snapshot(),
      // Под сомнением прежние кнопки после подъёма не оживают: совпавший вид
      // вернул бы им право на дело.
      shown: live.doubt !== undefined ? '' : live.shown,
      page: live.page,
      ...(live.doubt === undefined
        ? {}
        : {
            doubt: {
              unsure: live.doubt.unsure,
              ...(live.doubt.repeat ? { repeat: live.doubt.repeat } : {}),
            },
          }),
      ...(live.resent === undefined ? {} : { resent: live.resent }),
      ...place,
    };
  }

  /** Подписка снята, экземпляр закрыт. */
  close(): void {
    this.detach();
  }

  /**
   * Вид, где отказ чтения без ответа назван «Экран не открылся»; свой текст
   * экрана на этот код по-прежнему главнее. Прочий вид — как есть.
   */
  private unopened(view: InstanceView): InstanceView {
    const { refusal } = view;
    return refusal === undefined || !RefusalText.unanswered(refusal)
      ? view
      : {
          ...view,
          refusal: { ...refusal, text: CONVERSATION_TEXTS.notOpened },
        };
  }

  /** Показ вида сборщиком; «Назад» — когда путь не пуст (отпечаток — с ним). */
  private compose(view: InstanceView): ComposedScreen {
    return this.parts.composer.compose(view, !this.parts.path.empty());
  }

  private async restore(
    json: unknown,
    trace: Trace,
  ): Promise<ScreenInstance | undefined> {
    const { runtime, contexts } = this.parts.spec;
    const restored = await runtime.restore(json, {
      context: await contexts.context(trace),
      trace: trace.toJSON(),
    });
    return restored.ok ? restored.value : undefined;
  }

  /** Новый живой экран со следующим номером; прежний закрыт. */
  private replace(instance: ScreenInstance): void {
    this.attach(instance, this.issue(), { shown: '', page: 0 });
  }

  private attach(
    instance: ScreenInstance,
    serial: Serial,
    from: ShownState,
  ): void {
    this.detach();
    // Проактивный показ — только на перечитывание: на `acted` и `local`
    // показ даёт сам обработчик сигнала.
    const unlisten = instance.onChange((change) => {
      if (change.cause === 'refreshed' || change.cause === 'behind') {
        this.parts.refreshed(instance);
      }
    });
    this.live = {
      serial,
      instance,
      unlisten,
      shown: from.shown,
      page: from.page,
    };
  }

  private detach(): void {
    const live = this.live;
    this.live = undefined;
    live?.unlisten();
    live?.instance.close();
  }
}
