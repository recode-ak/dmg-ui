import * as v from 'valibot';
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import type {
  MessageHandle,
  MessengerPort,
  SendOptions,
} from '../messenger/messenger.types';
import {
  CONVERSATION_TEXTS,
  MAX_HANDLES,
  MAX_REFS,
} from './conversation.const';
import type {
  ConversationSignal,
  ConversationTextOverrides,
  LiveScreenJson,
  PlaceJson,
  Serial,
} from './conversation.types';
import type { ConversationLog } from './conversation-log';
import type { ConversationReplies } from './conversation-replies';
import { PlaceMessageSchema } from './conversation-snapshot';
import { Sha256 } from './sha256';

/** Части беседы, через которые идёт отправка. */
type OutputParts = {
  readonly messenger: MessengerPort;
  readonly peer: string;
  readonly replies: ConversationReplies;
  readonly log: ConversationLog;
  /** Id живого экрана-разговора (`talk`): показанное им в снимок не идёт. */
  readonly talking: () => string | undefined;
  /** Слова приложения: устаревшая кнопка, непринятый текст. */
  readonly texts?: ConversationTextOverrides;
};

/** Доставленное сообщение показа: handle и сообщение со ссылками. */
type Placed = { readonly handle: MessageHandle; readonly message: Message };

/**
 * Отправка беседы (D-UI-51, D-UI-52): живое место — сообщения последнего
 * показа вида или шага, положение (место последнее в беседе), след в
 * истории по ключу. Показ правит место на месте или уводит прежнее
 * (`retire` с нажатым) и шлёт новыми; заметки и реакции на нажатие — вне места.
 * @see conversation-show.test.ts
 */
export class ConversationOutput {
  private handles: readonly MessageHandle[];
  private message: Message | undefined;
  private history: string | undefined;
  /** Номер экрана, чей вид со следом показывает место. */
  private owner: Serial | undefined;
  private latest: boolean;
  /** Сообщение места доставлено на экране-разговоре. */
  private talk = false;
  /** Экран-разговор, чей показ в месте последним. */
  private shownTalk: string | undefined;
  /** Сколько раз в место шёл показ — вид или шаг, дошедший или нет. */
  private attempted = 0;
  /**
   * Что стоит в чате последним показом места: вид живого экрана или его шаг.
   * Показ не дошёл до последнего сообщения (кнопки — в нём), экран открыт
   * без показа или шаг потерял мастера — ничего. В снимок не идёт: после
   * подъёма место с записанным сообщением считается шагом. У экрана-разговора
   * сообщения в снимке нет, как и черновика, — его место может быть мёртвым
   * шагом, поэтому не стоит.
   */
  private standing: 'view' | 'step' | undefined;
  /**
   * Последний показ в место не дошёл до сообщения с кнопками (D-UI-268); в
   * снимок идёт ключом `missed`.
   */
  private lost: boolean;
  /**
   * Ссылки показов, после которых новый не дошёл: их кнопки могли остаться в
   * чате. Только в памяти, не больше таблицы ссылок.
   */
  private left: readonly string[] = [];
  /** Не дошёл вид, и с тех пор ничего не дошло: его слов человек не читал. */
  private unreadView = false;
  /** Ссылки кнопок последнего показа в место, дошёл он или нет. */
  private sent: readonly string[] = [];
  /** Ждёт показа с текстом экрана-разговора — его сообщение не для снимка. */
  private quoted = false;
  /** Сигнал собеседника не нажатие: положение сбивается до первого показа или с концом сигнала. */
  private knocking = false;
  /** Ссылка нажатия текущего сигнала; сигнал не нажатие — нет. */
  private press: string | undefined;
  /** Текст ответа на нажатие, который дала реакция. */
  private reply: string | undefined;

  constructor(
    private readonly parts: OutputParts,
    screen?: LiveScreenJson,
  ) {
    this.handles = screen?.handles ?? [];
    this.message = screen?.message;
    this.history = screen?.history;
    this.owner = screen?.history === undefined ? undefined : screen.serial;
    this.latest = screen?.latest === true;
    this.lost = screen?.missed === true;
    this.standing =
      this.message === undefined || this.lost ? undefined : 'step';
  }

  /** Начало сигнала: `press` — ссылка нажатого и сбор текста ответа; иное сбивает положение. */
  begin(signal: ConversationSignal): void {
    this.reply = undefined;
    this.press = signal.kind === 'press' ? signal.ref : undefined;
    // Нажата кнопка «недошедшего» показа — порт ошибся: человек его видит.
    if (this.press !== undefined && this.sent.includes(this.press)) {
      this.lost = false;
      this.unreadView = false;
    }
    this.knocking = signal.kind !== 'press';
  }

  /** Конец сигнала: текст ответа на нажатие, если реакция его дала; сигнал не исполнен (`done` ложно) — место прежнее, текста нет. */
  end(done: boolean): string | undefined {
    if (done) this.knocked();
    const reply = done ? this.reply : undefined;
    this.knocking = false;
    this.press = undefined;
    this.reply = undefined;
    return reply;
  }

  /**
   * Вид живого экрана `screen` в место; `key` — ключ следа в истории как его
   * дало представление. Ответ — доставлен ли показ: дошло последнее
   * сообщение, с кнопками. Дошла часть — ключ истории прежний, и следующее
   * перечитывание пришлёт вид (D-UI-269).
   */
  async view(
    screen: Serial,
    messages: readonly Message[],
    key: string | undefined,
    send?: SendOptions,
  ): Promise<boolean> {
    const history = key === undefined ? undefined : await Sha256.hex(key);
    const kept =
      this.history === undefined ||
      (this.owner === screen && this.history === history);
    if (!(await this.place('view', messages, kept, send))) return false;
    this.history = history;
    this.owner = history === undefined ? undefined : screen;
    return true;
  }

  /**
   * Шаг живого экрана (вопрос поля, подтверждение) в место; ключа истории нет.
   * Сообщений несколько, когда перед вопросом идёт прежний текст поля.
   */
  async step(...messages: readonly Message[]): Promise<void> {
    const kept = this.history === undefined;
    if (!(await this.place('step', messages, kept))) return;
    this.history = undefined;
    this.owner = undefined;
  }

  /** Заметка — новое сообщение вне места; доставлена — положение сбито. */
  async note(text: string): Promise<void> {
    await this.aside(this.parts.replies.note(text));
  }

  /**
   * Сообщение вне места (справка, заметка): новое; доставлено — положение
   * сбито, ответ — его handle; не доставлено — `undefined`, место прежнее.
   */
  async aside(message: Message): Promise<MessageHandle | undefined> {
    this.knocked();
    const handle = await this.show(message);
    if (handle !== undefined) this.latest = false;
    return handle;
  }

  /** Реакция на нажатие: у мессенджера с ответом на нажатие — текст ответа, иначе заметка. */
  async react(text: string): Promise<void> {
    if (!this.toast(text)) await this.note(text);
  }

  /**
   * Только всплывающий ответ на нажатие: у мессенджера с ответом на нажатие
   * — текст ответа и `true`; иначе ничего и `false` (текст несёт сообщение).
   */
  toast(text: string): boolean {
    const { pressAnswer } = this.parts.messenger.capabilities;
    if (this.press === undefined || pressAnswer === undefined) return false;
    this.reply = text;
    return true;
  }

  /** Нажатие по закрытому экрану: ответ «кнопка устарела» (текст может заменить приложение). */
  async closed(): Promise<void> {
    await this.react(this.parts.texts?.closed ?? CONVERSATION_TEXTS.closed);
  }

  /** Нажатие по неизвестной ссылке: ответ «кнопка устарела» (текст может заменить приложение). */
  async unknownRef(): Promise<void> {
    await this.react(this.unknownRefText());
  }

  /** Текст «кнопка устарела» — приложения или пакета: и для заметки перед видом. */
  unknownRefText(): string {
    return this.parts.texts?.unknownRef ?? CONVERSATION_TEXTS.unknownRef;
  }

  /** Ответ на текст, которого экран не ждёт, — приложения или пакета; `above` — выше есть что нажать. */
  noText(above: boolean): string {
    const own = this.parts.texts?.noText;
    return above
      ? (own?.above ?? CONVERSATION_TEXTS.noText)
      : (own?.bare ?? CONVERSATION_TEXTS.noTextBare);
  }

  /** Следующий показ несёт перед видом текст экрана-разговора. */
  quote(): void {
    this.quoted = true;
  }

  /** Последний показ экрана-разговора: экран и ссылки его кнопок. */
  talkView():
    | { readonly screen: string; readonly refs: readonly string[] }
    | undefined {
    const screen = this.shownTalk;
    if (screen === undefined) return undefined;
    return { screen, refs: this.refs() };
  }

  /** Ссылки кнопок последнего сообщения места. */
  refs(): readonly string[] {
    return this.message?.options.map((option) => option.ref) ?? [];
  }

  /** Последний показ в место не дошёл: человек не видел того, что в нём было. */
  missed(): boolean {
    return this.lost;
  }

  /** Не дошёл вид: слова над ним человек не читал. */
  unseenView(): boolean {
    return this.unreadView;
  }

  /** Кнопка `ref` могла остаться в чате от показа, после которого новый не дошёл. */
  stranded(ref: string): boolean {
    return this.left.includes(ref);
  }

  /** Счётчик показов в место: не вырос — разбор сигнала туда ничего не слал. */
  attempts(): number {
    return this.attempted;
  }

  /** Живой экран стоит в чате: ответ о нём можно дать отдельным сообщением. */
  stands(): boolean {
    return this.standing !== undefined;
  }

  /** В чате стоит шаг живого экрана (вопрос поля, подтверждение). */
  stepped(): boolean {
    return this.standing === 'step';
  }

  /** Показ `count` сообщений в то же место — правка: место последнее, сообщений столько же и канал правит. */
  inPlace(count: number): boolean {
    const { capabilities } = this.parts.messenger;
    return this.latest && this.handles.length === count && capabilities.edit;
  }

  /** Живого экрана в чате больше нет; `step` — только если там стоит шаг. */
  lapse(only?: 'step'): void {
    if (only === undefined || this.standing === only) this.standing = undefined;
  }

  /** Сообщение `handle` — в живом месте: вид экрана или его шаг (вопрос поля, подтверждение). */
  places(handle: MessageHandle): boolean {
    return this.handles.includes(handle);
  }

  /** Положение сбито извне (уведомление). */
  knock(): void {
    this.latest = false;
  }

  /**
   * Место — для снимка (поля `LiveScreenJson`). Сообщение экрана-разговора и
   * сообщение с его текстом перед видом не пишутся. Сообщение сверх пределов
   * схемы в снимок не идёт: снимок пишется без него, после перезапуска уход
   * прежнего сообщения (`retire`) пропускается. Ссылок сверх предела схемы
   * (вид из `MAX_VIEW_MESSAGES` сообщений и строка над ним, D-UI-269) — в
   * снимке последние и без положения: после подъёма показ идёт новыми, иначе
   * правка по равному числу оставила бы строку висеть сверху.
   */
  toJSON(): PlaceJson {
    const { history } = this;
    const message =
      !this.talk && v.is(PlaceMessageSchema, this.message)
        ? this.message
        : undefined;
    const cut = this.handles.length > MAX_HANDLES;
    return {
      handles: this.handles.slice(-MAX_HANDLES),
      ...(this.latest && !cut ? { latest: true } : {}),
      ...(history === undefined ? {} : { history }),
      ...(message === undefined ? {} : { message }),
      ...(this.lost ? { missed: true } : {}),
    };
  }

  /**
   * Показ в место: на месте, если место последнее, не защищено следом
   * (`kept`) и число сообщений совпало (вид пока один — `text`); иначе новыми.
   * Не доставлено ни одно — место прежнее: следующий показ поправит его и
   * вернёт варианты. Пустые в порт не уходят. Место сменилось — true.
   */
  private async place(
    as: 'view' | 'step',
    all: readonly Message[],
    kept: boolean,
    send?: SendOptions,
  ): Promise<boolean> {
    this.knocked();
    const messages = all.filter((m) => !ConversationOutput.blank(m));
    if (messages.length === 0) return false;
    this.attempted += 1;
    this.lapse();
    // До отправки: порт может и бросить, а чат — измениться частью.
    const before = this.left;
    this.left = [...before, ...this.refs()].slice(-MAX_REFS);
    this.lost = true;
    this.unreadView ||= as === 'view';
    this.sent = messages.at(-1)?.options.map((option) => option.ref) ?? [];
    const targets = kept && this.latest ? this.targets(messages) : undefined;
    const placed =
      targets === undefined
        ? await this.renew(messages, send)
        : await this.update(targets, send);
    if (placed === undefined || placed.length === 0) return false;
    this.handles = placed.map((p) => p.handle);
    this.message = placed.at(-1)?.message;
    // Дошла часть — место новое, а показ не доставлен: кнопок в чате нет.
    const delivered = this.message === messages.at(-1);
    if (delivered) {
      this.standing = as;
      this.lost = false;
      this.unreadView = false;
      // Заменённый показ ушёл из чата: его ссылки больше не в счёт.
      this.left = before;
    }
    this.latest = true;
    this.shownTalk = this.parts.talking();
    this.talk = this.quoted || this.shownTalk !== undefined;
    this.quoted = false;
    return delivered;
  }

  /** Сообщения места в пару к новым — когда их столько же; иначе `undefined`. */
  private targets(messages: readonly Message[]): readonly Placed[] | undefined {
    if (this.handles.length !== messages.length) return undefined;
    const targets: Placed[] = [];
    for (const [i, handle] of this.handles.entries()) {
      const message = messages[i];
      if (message === undefined) return undefined;
      targets.push({ handle, message });
    }
    return targets;
  }

  /** Правка по порядку; первое новое (`edited: false`) — прежнее последнее уходит, остальные новыми. Недоставка — место прежнее. */
  private async update(
    targets: readonly Placed[],
    send?: SendOptions,
  ): Promise<readonly Placed[] | undefined> {
    const { messenger, peer, log } = this.parts;
    const placed: Placed[] = [];
    for (const [i, { handle, message }] of targets.entries()) {
      const updated = await messenger.update(peer, handle, message, send);
      if (!updated.ok) {
        log.undelivered('update', updated.error.reason);
        return undefined;
      }
      placed.push({ handle: updated.value.handle, message });
      if (!updated.value.edited) {
        await this.retire();
        const rest = targets.slice(i + 1).map((t) => t.message);
        return [...placed, ...(await this.shown(rest, send))];
      }
    }
    return placed;
  }

  /** Новыми: прежнее последнее сообщение места уходит, затем каждое — `show`. */
  private async renew(
    messages: readonly Message[],
    send?: SendOptions,
  ): Promise<readonly Placed[]> {
    await this.retire();
    return this.shown(messages, send);
  }

  /** Новые сообщения по порядку; доставленные. */
  private async shown(
    messages: readonly Message[],
    send?: SendOptions,
  ): Promise<readonly Placed[]> {
    const placed: Placed[] = [];
    for (const message of messages) {
      const handle = await this.show(message, send);
      if (handle !== undefined) placed.push({ handle, message });
    }
    return placed;
  }

  /** Новое сообщение; пустое в порт не уходит, недоставка — `warn` без данных. */
  private async show(
    message: Message,
    send?: SendOptions,
  ): Promise<MessageHandle | undefined> {
    if (ConversationOutput.blank(message)) return undefined;
    const { messenger, peer, log } = this.parts;
    const delivery = await messenger.show(peer, message, send);
    if (delivery.ok) return delivery.value;
    log.undelivered('show', delivery.error.reason);
    return undefined;
  }

  /** Прежнее последнее сообщение места с вариантами или ссылками уходит; `chosen` — нажатое, если оно из его вариантов. */
  private async retire(): Promise<void> {
    const { message, press } = this;
    const handle = this.handles.at(-1);
    if (message === undefined || handle === undefined) return;
    if (message.options.length === 0 && (message.links?.length ?? 0) === 0) {
      return;
    }
    const { messenger, peer, log } = this.parts;
    const chosen = message.options.some((o) => o.ref === press)
      ? press
      : undefined;
    const retired = await messenger.retire(peer, handle, message, chosen);
    if (!retired.ok) log.undelivered('retire', retired.error.reason);
  }

  /** Сигнал собеседника сбил положение: применяется с первым показом сигнала. */
  private knocked(): void {
    if (!this.knocking) return;
    this.knocking = false;
    this.latest = false;
  }

  private static blank(message: Message): boolean {
    return message.options.length === 0 && PlainText.of(message.text) === '';
  }
}
