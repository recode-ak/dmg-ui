import type { Trace } from 'dmg-core';
import {
  type ActionField,
  type ActionView,
  AddressCodec,
  type AnyUiAppDef,
  type InstanceJson,
  type InstanceView,
  type LocalView,
  type ScreenInstance,
  UiIds,
} from 'dmg-ui';
import type { DeliveredNotification, DeliveryOutcome } from 'dmg-ui/server';
import type {
  MessageHandle,
  MessengerCapabilities,
  SendOptions,
} from '../messenger/messenger.types';
import { ScreenComposer } from '../view/screen-composer';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import {
  CONVERSATION_TEXTS,
  HELP_CARD_TEXTS,
  MAX_PEER_LENGTH,
  MAX_REF_LENGTH,
  MAX_SIGNAL_ID,
  MAX_SIGNAL_TEXT,
  MIN_OPTIONS,
} from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
  ConversationSpec,
  RefEntry,
} from './conversation.types';
import { ConversationBusy } from './conversation-busy';
import { ConversationHelp } from './conversation-help';
import { ConversationInput } from './conversation-input';
import { ConversationLog } from './conversation-log';
import { ConversationNotices } from './conversation-notices';
import { ConversationOutcomes } from './conversation-outcomes';
import { ConversationOutput } from './conversation-output';
import { ConversationPath } from './conversation-path';
import { ConversationQueue } from './conversation-queue';
import { ConversationReplies } from './conversation-replies';
import { ConversationScreens } from './conversation-screens';
import { HelpDeck } from './help-deck';
import { type Arrival, type LatePress, LatePresses } from './late-presses';
import { OptionLayout } from './option-layout';
import { RefTable } from './ref-table';
import { ScreenLinks } from './screen-links';
import { SeenIds } from './seen-ids';
import { TypedChoice } from './typed-choice';
import { WizardForms } from './wizard-forms';
import { WizardReplies } from './wizard-replies';

/** Сигнал текста собеседника. */
type TextSignal = Extract<ConversationSignal, { readonly kind: 'text' }>;

/**
 * Беседа одного собеседника (D-UI-43, D-UI-107): сигналы мессенджера и
 * проактивные показы идут по одному через очередь, повтор id отсеивается,
 * нажатие разбирается по записи таблицы ссылок, вход действия с полями
 * собирает черновик, исходы ядра — по таблице политик (гайд
 * `channel-package.md`), «Назад» — по пути переходов беседы или действием
 * вместо «Назад» живого экрана, справка —
 * карточками или по виду живого экрана
 * (`ConversationHelp`); ссылка на экран, вход по коду и по адресу
 * проекта — `ScreenLinks` (D-UI-127).
 *
 * @see conversation.test.ts
 */
export class Conversation {
  private readonly spec: ConversationSpec;
  private readonly queue = new ConversationQueue();
  private readonly refs: RefTable;
  private readonly seen: SeenIds;
  /**
   * Принятые сигналы без ответа: в снимок не идут, иначе повтор апдейта после
   * падения посреди дела отсеялся бы молча.
   */
  private readonly underway = new Set<string>();
  private readonly notices: ConversationNotices;
  private readonly replies: ConversationReplies;
  private readonly wizardReplies: WizardReplies;
  private readonly forms: WizardForms;
  private readonly log: ConversationLog;
  private readonly output: ConversationOutput;
  private readonly path: ConversationPath;
  private readonly screens: ConversationScreens;
  private readonly input: ConversationInput;
  private readonly outcomes: ConversationOutcomes;
  private readonly help: ConversationHelp;
  private readonly screenLinks: ScreenLinks;
  private readonly composer: ScreenComposer;
  private readonly busy: ConversationBusy;
  private readonly late: LatePresses;
  private readonly ids: UiIds;
  private closed = false;

  /** Возможности не годятся (`options.max < 3`, `options.ref < 16`) или нет входа home — бросок. */
  constructor(spec: ConversationSpec, snapshot?: ConversationSnapshot) {
    Conversation.assertFits(spec.app, spec.home, spec.messenger.capabilities);
    this.spec = spec;
    this.ids = new UiIds(spec.app.set);
    const home = this.homeScreen();
    this.refs = new RefTable(spec.epochs(), snapshot?.refs);
    this.seen = new SeenIds(snapshot?.seen);
    this.path = new ConversationPath(snapshot?.path);
    this.log = new ConversationLog(
      spec.logger,
      spec.messenger.capabilities.name,
    );
    this.busy = new ConversationBusy({
      messenger: spec.messenger,
      peer: spec.peer,
      log: this.log,
      ...(spec.after === undefined ? {} : { after: spec.after }),
    });
    this.replies = new ConversationReplies(
      spec.views,
      this.refs,
      new OptionLayout(spec.messenger.capabilities.options.max),
      spec.messenger.capabilities,
      home,
    );
    this.wizardReplies = new WizardReplies(
      this.replies,
      spec.messenger.capabilities,
    );
    this.forms = new WizardForms(spec.app, spec.requestIds);
    // Один кодек адреса на беседу: живой экран и ссылки на экран.
    const codec = new AddressCodec(spec.app.set);
    const composer = new ScreenComposer(
      spec.views,
      spec.messenger.capabilities,
    );
    this.composer = composer;
    this.output = new ConversationOutput(
      {
        messenger: spec.messenger,
        peer: spec.peer,
        replies: this.replies,
        log: this.log,
        talking: () => {
          const screen = this.screens.current()?.instance.view().screen;
          return this.talks(screen) ? screen : undefined;
        },
        ...(spec.texts === undefined ? {} : { texts: spec.texts }),
      },
      snapshot?.screen,
    );
    this.late = new LatePresses(this.refs, this.output);
    this.notices = new ConversationNotices(
      {
        messenger: spec.messenger,
        peer: spec.peer,
        views: spec.views,
        refs: this.refs,
        replies: this.replies,
        log: this.log,
        output: this.output,
        actions: spec.actions,
        begun: async () => spec.begun?.(),
      },
      snapshot?.notified,
    );
    this.screens = new ConversationScreens(
      {
        spec,
        composer,
        codec,
        path: this.path,
        replies: this.replies,
        output: this.output,
        refs: this.refs,
        log: this.log,
        refreshed: (instance) => this.refreshed(instance),
        rebased: (serial, from, to) => this.input.rebase(serial, from, to),
        asked: async () => {
          const wizard = this.input.active();
          if (wizard === undefined) return false;
          await this.input.again(wizard);
          return true;
        },
        drafts: (serial) => this.input.drafts(serial),
        talks: (screen) => this.talks(screen),
      },
      snapshot?.serial ?? 0,
      snapshot?.screen,
    );
    this.input = new ConversationInput(
      {
        screens: this.screens,
        replies: this.wizardReplies,
        output: this.output,
        forms: this.forms,
        run: (wizard, trace, confirmed) =>
          this.outcomes.run(wizard, trace, confirmed),
        asking: (draft) =>
          this.output.refs().some((ref) => {
            const entry = this.refs.entry(ref);
            return entry?.kind === 'confirm' && entry.draft === draft;
          }),
        insteadOfBack: (trace) => this.insteadOfBack(trace),
        endTalk: (trace) => this.endTalk(trace),
        forget: (ref) => this.refs.drop([ref]),
      },
      snapshot?.draft,
      snapshot?.interrupted ?? false,
    );
    this.outcomes = new ConversationOutcomes({
      screens: this.screens,
      replies: this.replies,
      output: this.output,
      composer,
      input: this.input,
      ids: this.ids,
      set: spec.app.set,
    });
    let deck: HelpDeck | undefined;
    this.help = new ConversationHelp({
      app: spec.app,
      messenger: spec.messenger,
      peer: spec.peer,
      refs: this.refs,
      replies: this.replies,
      output: this.output,
      log: this.log,
      screens: this.screens,
      input: this.input,
      composer,
      contexts: spec.contexts,
      home,
      deck: () => {
        deck ??= HelpDeck.of({
          app: spec.app,
          capabilities: spec.messenger.capabilities,
          ...(spec.texts?.help === undefined ? {} : { texts: spec.texts.help }),
        });
        return deck;
      },
      texts: spec.texts?.help ?? HELP_CARD_TEXTS,
    });
    this.screenLinks = new ScreenLinks({
      ...(spec.links === undefined ? {} : { links: spec.links }),
      screens: this.screens,
      output: this.output,
      log: this.log,
      codec,
    });
  }

  /** `id` экрана входа home — главное меню: там справка — карточки. */
  private homeScreen(): string {
    const { app, home } = this.spec;
    const entry = app.entries[home];
    if (entry === undefined) throw new Error(`Conversation: нет входа ${home}`);
    return this.ids.screen(entry.address.screen);
  }

  /** Сборка беседы с этими приложением, входом home и возможностями; не годится — бросок. */
  static assertFits(
    app: AnyUiAppDef,
    home: string,
    capabilities: MessengerCapabilities,
  ): void {
    const { max, ref } = capabilities.options;
    if (max < MIN_OPTIONS) {
      throw new Error(
        `Conversation: вариантов ${max}, нужно не меньше ${MIN_OPTIONS}`,
      );
    }
    if (ref < MAX_REF_LENGTH) {
      throw new Error(
        `Conversation: ссылка до ${ref} знаков, нужно ${MAX_REF_LENGTH}`,
      );
    }
    if (!Object.hasOwn(app.entries, home)) {
      throw new Error(
        `Conversation: у приложения ${app.name} нет входа ${home}`,
      );
    }
  }

  /** Собеседник годится: непустой, не длиннее `MAX_PEER_LENGTH` (сигнал и порт `peers`). */
  static fitsPeer(peer: string): boolean {
    return peer.length > 0 && peer.length <= MAX_PEER_LENGTH;
  }

  /**
   * Предел сигнала нарушен — причина; сигнал в пределах — `undefined`. Текст
   * `text`, параметр `enter` и JSON адреса `open` — до `MAX_SIGNAL_TEXT`
   * знаков (`text`); адрес без JSON-представления — тоже `text`. Цитата
   * и handle сообщения `text` — до `MAX_SIGNAL_ID` (`replyTo`, `handle`).
   */
  static rejects(
    signal: ConversationSignal,
  ): 'peer' | 'signalId' | 'text' | 'replyTo' | 'handle' | undefined {
    if (!Conversation.fitsPeer(signal.peer)) return 'peer';
    if (signal.id.length > MAX_SIGNAL_ID) return 'signalId';
    if (Conversation.textLength(signal) > MAX_SIGNAL_TEXT) return 'text';
    if (signal.kind !== 'text') return undefined;
    if ((signal.replyTo?.length ?? 0) > MAX_SIGNAL_ID) return 'replyTo';
    if ((signal.handle?.length ?? 0) > MAX_SIGNAL_ID) return 'handle';
    return undefined;
  }

  /** Длина внешнего текста сигнала: текст, параметр входа, JSON адреса; не сериализуется — сверх предела. */
  private static textLength(signal: ConversationSignal): number {
    switch (signal.kind) {
      case 'text':
        return signal.text.length;
      case 'enter':
        return (signal.param?.length ?? 0) + (signal.text?.length ?? 0);
      case 'open':
        try {
          return JSON.stringify(signal.address)?.length ?? 0;
        } catch {
          return Number.POSITIVE_INFINITY;
        }
      default:
        return 0;
    }
  }

  /** Сигнал пришёл: зовётся до того, как он встанет в очередь. */
  arrive(signal: ConversationSignal): Arrival {
    return this.late.arrive(signal);
  }

  /**
   * Сигнал в очередь; повтор id — false и ничего. На нажатие — ровно один
   * ответ, последней операцией: с текстом реакции, если она его дала; при
   * дефекте — без текста. Дефект беседы — бросок наружу. Нажатие, пришедшее,
   * пока готовится ответ, дожидается его (`LatePresses`): `arrival` — отметка
   * прихода от узла, чья очередь впереди этой; без неё беседа берёт свою.
   */
  receive(signal: ConversationSignal, arrival?: Arrival): Promise<boolean> {
    if (!this.seen.accept(signal.id)) return Promise.resolve(false);
    this.underway.add(signal.id);
    const { late, answered } = arrival ?? this.arrive(signal);
    return this.queue.run(async () => {
      this.output.begin(signal);
      let done = false;
      try {
        await this.busy.during(() => this.handle(signal, late));
        done = true;
      } finally {
        this.underway.delete(signal.id);
        if (arrival === undefined) answered();
        const reply = this.output.end(done);
        if (signal.kind === 'press') await this.answer(signal.press, reply);
      }
      return true;
    });
  }

  snapshot(): ConversationSnapshot {
    const screen = this.screens.toJSON();
    const kept = this.input.toJSON();
    // Черновик экрана-разговора держит набранный текст — в снимок не идёт.
    const draft =
      kept === undefined || this.talks(kept.address.screen) ? undefined : kept;
    const notified = this.notices.toJSON();
    return {
      version: 2,
      person: this.spec.person,
      serial: this.screens.last(),
      refs: this.refs.toJSON(),
      seen: this.seen.toJSON().filter((id) => !this.underway.has(id)),
      ...(notified.length === 0 ? {} : { notified }),
      ...(screen === undefined ? {} : { screen }),
      ...(draft === undefined ? {} : { draft }),
      ...(this.path.empty() ? {} : { path: this.path.toJSON() }),
    };
  }

  /**
   * Уведомление собеседнику, в очереди беседы; исход — дошло, повтор по
   * событию или порт отказал (D-UI-211). Бросок представления — наружу.
   */
  notify(
    notification: DeliveredNotification,
    send?: Pick<SendOptions, 'silent'>,
  ): Promise<DeliveryOutcome> {
    return this.queue.run(() => this.notices.deliver(notification, send));
  }

  /** Снимок живого экземпляра ядра; нет экрана — `undefined`. */
  screen(): InstanceJson | undefined {
    return this.screens.instance();
  }

  /** Очередь беседы и очередь живого экземпляра отработали, новых задач не пришло (TST-04). */
  async settled(): Promise<void> {
    let mark: number;
    do {
      mark = this.queue.queued();
      await this.queue.idle();
      await this.screens.current()?.instance.settled();
    } while (mark !== this.queue.queued());
  }

  /** Подписка живого экрана снята, экземпляр закрыт; проактивных показов больше нет. */
  close(): void {
    this.closed = true;
    this.screens.close();
  }

  private async handle(
    signal: ConversationSignal,
    late: LatePress | undefined,
  ): Promise<void> {
    const trace = this.spec.traces.next();
    // Экран снимка не восстановлен: вход исполняется, остальное поглощает home.
    const entering = signal.kind === 'enter' || signal.kind === 'open';
    const live = await this.screens.wake(trace);
    // Единственное место фразы о прерванном вводе: и снимок прежней версии с
    // черновиком, и отложенный черновик, который ядро не восстановило.
    if (this.input.wake()) await this.output.note(WIZARD_TEXTS.legacy);
    if (!live) {
      await this.output.note(CONVERSATION_TEXTS.notRestored);
      if (!entering) {
        await this.screens.home(trace);
        return;
      }
    }
    switch (signal.kind) {
      case 'enter':
        if (!(await this.screenLinks.enter(signal.param, trace))) {
          await this.enter(signal.entry, trace, signal.text?.trim());
        }
        return;
      case 'open':
        await this.screenLinks.open(signal.address, trace);
        return;
      case 'text':
        await this.text(signal, trace);
        return;
      case 'press':
        await this.press(signal.ref, trace, late);
        return;
      case 'attachment':
        await this.output.note(CONVERSATION_TEXTS.attachment);
        return;
      case 'cancel':
        await this.input.cancel(trace);
        return;
      case 'back':
        await this.input.back(trace);
        return;
      case 'help':
        await this.help.show(trace);
        return;
      case 'link':
        await this.screenLinks.issue();
        return;
      default: {
        const unknownKind: never = signal;
        throw new Error(
          `Conversation: неизвестный сигнал ${(unknownKind as ConversationSignal).kind}`,
        );
      }
    }
  }

  /**
   * Текст собеседника: без живого экрана — home. Текст, пришедший, когда
   * беседа ждала поле-секрет (шаг мастера или одиночный ввод основного
   * действия; отключённое основное с первым полем-секретом; отложенный
   * черновик на шаге секрета), после разбора — мессенджеру на удаление: и
   * отвергнутый проверкой или правилом цитаты — секрет всё равно в чате.
   * Ожидание секрета читается до разбора (`ConversationInput.awaitsSecret`):
   * отказ цитаты выходит раньше сбора входа, а номер строки уводит с экрана
   * мастера. Номер, нажавший строку без живого мастера, — не секрет; промах
   * номера («нет варианта») при ожидании секрета — секрет.
   */
  private async text(signal: TextSignal, trace: Trace): Promise<void> {
    if (this.screens.current() === undefined) {
      await this.screens.home(trace);
      return;
    }
    const awaited = this.input.awaitsSecret();
    const went = await this.entered(signal, trace);
    const secret =
      went === 'secret' ||
      awaited === 'step' ||
      (awaited === 'entry' && went !== 'row');
    if (secret) await this.erase(signal.handle);
  }

  /**
   * Текст живому экрану: цитата не на сообщение его места — заметка-отказ
   * (`quote`); номер выбора — как нажатие (`row`), номер вне списка —
   * ответ заметкой (`miss`, D-UI-228); иначе — сбору входа: `secret` — текст ушёл
   * полю-секрету мастера, `input` — иному.
   */
  private async entered(
    signal: TextSignal,
    trace: Trace,
  ): Promise<'quote' | 'row' | 'miss' | 'secret' | 'input'> {
    if (
      signal.replyTo !== undefined &&
      !this.output.places(signal.replyTo) &&
      !this.talks(this.screens.current()?.instance.view().screen)
    ) {
      await this.output.note(CONVERSATION_TEXTS.foreignQuote);
      return 'quote';
    }
    // Ответ на вопрос, которого человек не видел, в поле не попадает.
    if (this.input.active() !== undefined && (await this.screens.reshown())) {
      return 'input';
    }
    const typed = await this.typed(signal.text, trace);
    if (typed !== undefined) return typed;
    // Сверх предела сигнала оформление не читается, сам текст — прежний.
    const marked =
      signal.marked !== undefined && signal.marked.length <= MAX_SIGNAL_TEXT
        ? signal.marked
        : undefined;
    const secret = await this.input.text(signal.text, trace, marked);
    return secret ? 'secret' : 'input';
  }

  /** Сообщение собеседника — на удаление; нет handle или `erase` — ничего; недоставка — в лог, ответ прежний. */
  private async erase(handle: MessageHandle | undefined): Promise<void> {
    const { messenger, peer } = this.spec;
    if (handle === undefined || messenger.erase === undefined) return;
    const delivery = await messenger.erase(peer, handle);
    if (!delivery.ok) this.log.undelivered('erase', delivery.error.reason);
  }

  /**
   * Вход приложения. Вход с текстом (`text: true`) и непустой текст — экран
   * открыт без показа, текст получает основное действие; если после этого в
   * место ничего не слали — вид показывается.
   */
  private async enter(
    name: string,
    trace: Trace,
    text?: string,
  ): Promise<void> {
    const { entries } = this.spec.app;
    // Имя входа — внешние данные: `constructor` и прочие имена прототипа — не вход.
    const entry = Object.hasOwn(entries, name) ? entries[name] : undefined;
    if (entry === undefined) {
      await this.output.note(CONVERSATION_TEXTS.noEntry);
      return;
    }
    if (entry.text !== true || text === undefined || text === '') {
      await this.screens.enter(entry.address, trace);
      return;
    }
    // Текст в экран под сомнением стал бы делом: сначала проверка.
    if (this.screens.doubts(entry.address)) {
      await this.verify(trace);
      return;
    }
    await this.screens.enterUnshown(entry.address, trace);
    const before = this.output.attempts();
    await this.input.entry(text, trace);
    if (this.output.attempts() === before) await this.screens.show();
  }

  /**
   * Номер строки текстом (D-UI-159): строка — как нажатие её кнопки
   * (подтверждение и ревизия — те же), номер вне списка — ответ заметкой. При живом
   * мастере того же экрана (D-UI-161) номер видимой строки — тоже нажатие, а
   * прочий текст, и число вне списка тоже, — мастеру. `row` — строка нажата,
   * `miss` — ответ о номере вне списка, `undefined` — текст не номер
   * выбора: его берёт сбор входа.
   */
  private async typed(
    text: string,
    trace: Trace,
  ): Promise<'row' | 'miss' | undefined> {
    const on = this.screens.current();
    if (on === undefined) return undefined;
    const view = on.instance.view();
    const hit = new TypedChoice(view, this.spec.views.screen(view.screen)).of(
      text,
    );
    if (hit === undefined) return undefined;
    if (hit.kind === 'missing' && this.input.active() !== undefined) {
      return undefined;
    }
    if (hit.kind === 'missing') {
      await this.screens.decline(CONVERSATION_TEXTS.noNumber(hit.number));
      return 'miss';
    }
    // Номер назван по списку, нового вида которого человек не видел.
    if (await this.screens.reshown()) return 'row';
    if (await this.screens.outdated()) return 'row';
    const revision = await this.screens.actual(view.revision);
    if (revision === undefined) return 'row';
    await this.outcomes.act(
      on,
      {
        action: hit.action,
        revision,
        input: hit.input,
        confirmed: false,
      },
      trace,
    );
    return 'row';
  }

  /**
   * Проверка вместо жеста на экране под сомнением: с живым вводом — слова о
   * записи и шаг, без него — свежий вид.
   */
  private async verify(trace: Trace): Promise<void> {
    const wizard = this.input.active();
    if (wizard !== undefined) {
      await this.outcomes.unsure(wizard, trace);
      return;
    }
    const view = this.screens.current()?.instance.view();
    if (view !== undefined) await this.screens.actual(view.revision);
  }

  /**
   * Устаревшая кнопка — ссылки нет или действия уведомления больше нет в
   * наборе: с живым экраном — реакция «кнопка устарела», экран цел; без него
   * (хранилище бесед потеряно, кнопка уведомления до первого экрана) одной
   * реакции мало — вход «в начало» с той же заметкой («Без тупиков», D-UI-199).
   * Под сомнением неизвестная кнопка — проверка: она могла быть показана до
   * падения, до записи снимка.
   */
  private async stale(trace: Trace): Promise<void> {
    if (this.screens.current() === undefined) {
      await this.screens.home(trace, this.output.unknownRefText());
    } else if (await this.screens.reshown()) return;
    else if (this.screens.doubted()) await this.verify(trace);
    else await this.output.unknownRef();
  }

  /**
   * Нажатие по записи таблицы ссылок. `late` — пришло, пока готовился ответ:
   * на том же экране нажимается такая же кнопка нового вида, нет её —
   * «Экран обновился.» и вид.
   */
  private async press(
    ref: string,
    trace: Trace,
    late?: LatePress,
  ): Promise<void> {
    const live = this.screens.current()?.instance.view().screen;
    let pressed = ref;
    if (
      late !== undefined &&
      late.screen === live &&
      !this.screens.distrusts(ref)
    ) {
      const renewed = this.late.renewed(late);
      if (renewed === undefined) {
        await this.screens.show(CONVERSATION_TEXTS.stale);
        return;
      }
      pressed = renewed;
    }
    let entry = this.refs.entry(pressed);
    if (entry === undefined) {
      await this.stale(trace);
      return;
    }
    // Шаг мастера — его дело; отключённый вариант мастер не трогает, любой
    // другой уводит экран и тем откладывает черновик.
    if (ConversationInput.steps(entry)) {
      await this.input.step(entry, trace);
      return;
    }
    // Отключённый вариант ничего не меняет: ни мастер, ни экземпляр (D-UI-105).
    if (entry.kind === 'disabled') {
      const on = await this.screens.onScreen(entry.screen);
      if (on === undefined) return;
      const { revision } = on.instance.view();
      if ((await this.screens.actual(revision)) === undefined) return;
      await this.outcomes.disabled(on, entry.name);
      return;
    }
    if (
      Conversation.acts(entry) &&
      entry.screen === this.screens.current()?.serial
    ) {
      // Отказ ревизию не меняет: недошедший показ по ней не узнать (D-UI-268).
      if (await this.screens.reshown()) return;
      const revision = await this.screens.actual(entry.revision);
      if (revision === undefined) return;
      entry = { ...entry, revision };
    }
    switch (entry.kind) {
      case 'action': {
        const on = await this.screens.onScreen(entry.screen);
        if (on === undefined) return;
        const { action, revision } = entry;
        const view = on.instance.view();
        const fields = Conversation.fieldsOf(view.actions, action);
        if (fields.length > 0) {
          const target = { kind: 'action', action, revision } as const;
          await this.input.start(on.serial, view.address, target);
          return;
        }
        await this.outcomes.act(
          on,
          { ...entry, input: undefined, confirmed: false },
          trace,
        );
        return;
      }
      case 'row': {
        const on = await this.screens.onScreen(entry.screen);
        if (on === undefined) return;
        const { action, revision, input } = entry;
        await this.outcomes.act(
          on,
          { action, revision, input, confirmed: false },
          trace,
        );
        return;
      }
      case 'local': {
        const on = await this.screens.onScreen(entry.screen);
        if (on === undefined) return;
        const view = on.instance.view();
        const { local, revision } = entry;
        const fields = Conversation.fieldsOf(view.locals, local);
        if (revision !== view.revision) {
          await this.screens.show(CONVERSATION_TEXTS.stale);
        } else if (fields.length > 0) {
          const target = { kind: 'local', local, revision } as const;
          await this.input.start(on.serial, view.address, target);
        } else {
          await this.outcomes.local(on.instance, local);
        }
        return;
      }
      case 'confirm': {
        const on = await this.screens.onScreen(entry.screen);
        if (on === undefined) return;
        if (entry.draft !== undefined) {
          const wizard = this.input.live(entry.draft);
          if (wizard === undefined) {
            await this.input.dead(pressed, trace);
            return;
          }
          if (!entry.yes) await this.input.reask(wizard);
          else if (!(await this.input.repeated(pressed, wizard))) {
            // Введённое после вопроса человек не видел: сначала шаг.
            if (this.output.missed()) await this.input.again(wizard);
            else await this.input.confirmed(wizard, trace);
          }
          return;
        }
        if (!entry.yes) await this.screens.show();
        else
          await this.outcomes.act(
            on,
            { ...entry, input: entry.input, confirmed: true },
            trace,
          );
        return;
      }
      case 'page':
        await this.screens.turn(entry.owner, entry.page);
        return;
      case 'open':
        await this.screens.openJson(entry.address, trace);
        return;
      case 'notice':
        if ((await this.notices.act(entry, trace)) === 'unknown') {
          await this.stale(trace);
        }
        return;
      case 'back': {
        // «Назад» чужого экрана не снимает путь живого.
        const on = await this.screens.onScreen(entry.screen);
        if (on === undefined) return;
        if (await this.insteadOfBack(trace)) return;
        await this.screens.back(trace);
        return;
      }
      case 'home':
        await this.screens.home(trace);
        return;
      case 'help':
        await this.help.press(entry, trace);
        return;
      default: {
        const unknownKind: never = entry;
        throw new Error(
          `Conversation: неизвестная запись ${(unknownKind as RefEntry).kind}`,
        );
      }
    }
  }

  /**
   * Действие вместо «Назад» живого экрана доступно — исполнено, как нажатие
   * его кнопки (вопрос `confirm`, если объявлен): `true`. Нет живого экрана
   * или доступного действия — `false`, «Назад» идёт прежним путём.
   */
  private insteadOfBack(trace: Trace): Promise<boolean> {
    return this.pressLive((view) => this.composer.backAction(view), trace);
  }

  /** Конец разговора живого экрана доступен — исполнен, как нажатие: `true`. */
  private endTalk(trace: Trace): Promise<boolean> {
    return this.pressLive((view) => this.composer.endAction(view), trace);
  }

  /** Экран набора с `talk`; нет экрана или неизвестный — `false`. */
  private talks(screen: string | undefined): boolean {
    return this.ids.findScreen(screen ?? '')?.talk !== undefined;
  }

  /**
   * Действие живого экрана, названное `pick` по виду, — исполнено, как нажатие
   * его кнопки: `true`; нет экрана или действия — `false`.
   */
  private async pressLive(
    pick: (view: InstanceView) => string | undefined,
    trace: Trace,
  ): Promise<boolean> {
    const on = this.screens.current();
    if (on === undefined) return false;
    const view = on.instance.view();
    const action = pick(view);
    if (action === undefined) return false;
    if (await this.screens.reshown()) return true;
    if (await this.screens.outdated()) return true;
    const revision = await this.screens.actual(view.revision);
    if (revision === undefined) return true;
    await this.outcomes.act(
      on,
      { action, revision, input: undefined, confirmed: false },
      trace,
    );
    return true;
  }

  /** Запись исполняет действие по живому виду; «Нет» и шаги мастера — не жест действия. */
  private static acts(
    entry: RefEntry,
  ): entry is Extract<
    RefEntry,
    { readonly kind: 'action' | 'row' | 'local' | 'confirm' }
  > {
    if (entry.kind === 'confirm') return entry.yes && entry.draft === undefined;
    return (
      entry.kind === 'action' || entry.kind === 'row' || entry.kind === 'local'
    );
  }

  /** Поля входа действия вида; действия нет — полей нет. */
  private static fieldsOf(
    items: readonly (ActionView | LocalView)[],
    name: string,
  ): readonly ActionField[] {
    return items.find((item) => item.name === name)?.fields ?? [];
  }

  /** Перечитанный экземпляр — показ в очередь беседы, затем узлу — записать снимок; дефект показа — в лог. */
  private refreshed(instance: ScreenInstance): void {
    if (this.closed) return;
    this.queue
      .run(() => this.screens.refreshed(instance))
      .then(() => this.spec.shown?.())
      .catch((error: unknown) => {
        this.log.defect({ operation: 'refresh' }, error);
      });
  }

  private async answer(press: string, text?: string): Promise<void> {
    const { messenger, peer } = this.spec;
    const delivery = await messenger.answer(peer, press, text);
    if (!delivery.ok) this.log.undelivered('answer', delivery.error.reason);
  }
}
