import { err, ok } from 'dmg-core';
import { ExternalUrl } from 'dmg-ui';
import {
  type CommunityPort,
  type Delivery,
  type Message,
  MessageFit,
  type MessageHandle,
  type MessengerCapabilities,
  type MessengerPort,
  PlainText,
  type SendOptions,
  TextLength,
  type TopicHandle,
  type UndeliveredReason,
  type Updated,
} from 'dmg-ui/chat-ui';
import {
  EDITING_CAPABILITIES,
  HANDLE_PREFIX,
  WINDOWED_CAPABILITIES,
} from './memory-messenger.const';
import type {
  ChatLine,
  MemoryMessengerSpec,
  MemoryOperation,
  MessengerEntry,
  TopicLine,
} from './memory-messenger.types';

/** Тема в хранилище подставного мессенджера: название и сообщения меняются. */
type StoredTopic = { handle: TopicHandle; title: string; messages: Message[] };

/**
 * Подставной мессенджер в памяти (D-UI-40, D-UI-140): одна реализация порта с
 * журналом, поведение выводится из возможностей. Окно инициативы — по часам
 * теста, без таймеров; ответ собеседнику сам открывает окно. Порт сообщества —
 * если возможности объявляют операции или темы; темы хранятся по сообществу,
 * handle — `t<N>` и не выдаётся заново. Удаление сообщения собеседника
 * (`erase`) — только у сборки с `erase: true`: запись `erased`. «Ответ
 * готовится» (`busy`) — только у сборки с `busy: true`: собеседник в
 * `busied`, не в журнале, и заданный `failNext` сбой он не расходует.
 *
 * @see memory-messenger.test.ts
 */
export class MemoryMessenger implements MessengerPort {
  readonly journal: MessengerEntry[] = [];
  readonly capabilities: MessengerCapabilities;
  readonly community?: CommunityPort;
  declare readonly erase?: MessengerPort['erase'];
  declare readonly busy?: MessengerPort['busy'];
  /** Кому показано «ответ готовится», по порядку вызовов; в журнал не идёт. */
  readonly busied: string[] = [];
  private readonly clock: () => number;
  private readonly fit: MessageFit;
  /** Предел названия темы; `undefined` — тем нет. */
  private readonly titleLimit: TextLength | undefined;
  /** Сообщение темы сверх предела — `rejected` без записи. */
  private readonly titleMax: number;
  /** Темы по handle сообщества. */
  private readonly topicStore = new Map<string, StoredTopic[]>();
  /** Последний контакт собеседника, мс. */
  private readonly contacts = new Map<string, number>();
  /** Чей handle: правка на месте — только по handle того же собеседника. */
  private readonly owners = new Map<MessageHandle, string>();
  private shown = 0;
  private topicsShown = 0;
  private failure: UndeliveredReason | undefined;

  constructor(spec: MemoryMessengerSpec) {
    this.capabilities = spec.capabilities;
    this.clock = spec.clock ?? (() => 0);
    this.fit = new MessageFit(spec.capabilities);
    if (spec.erase === true) {
      this.erase = (peer, handle) => this.eraseMessage(peer, handle);
    }
    if (spec.busy === true) {
      this.busy = async (peer) => {
        this.busied.push(peer);
        return ok();
      };
    }
    const topic = spec.capabilities.community.topic;
    this.titleLimit =
      topic === undefined ? undefined : new TextLength(topic.title.unit);
    this.titleMax = topic?.title.max ?? 0;
    const { operations } = spec.capabilities.community;
    if (operations.length > 0 || topic !== undefined) {
      this.community = {
        exclude: (community, member) =>
          this.operate('exclude', community, member),
        invite: (community, member) =>
          this.operate('invite', community, member),
        approve: (community, member) =>
          this.operate('approve', community, member),
        decline: (community, member) =>
          this.operate('decline', community, member),
        createTopic: (community, title) => this.addTopic(community, title),
        renameTopic: (community, topic, title) =>
          this.renameTopic(community, topic, title),
        deleteTopic: (community, topic) => this.deleteTopic(community, topic),
        writeTopic: (community, topic, message) =>
          this.writeTopic(community, topic, message),
      };
    }
  }

  /** «Правит сообщения, вариантов много». */
  static editing(): MemoryMessenger {
    return new MemoryMessenger({ capabilities: EDITING_CAPABILITIES });
  }

  /** «Не правит, три варианта, окно инициативы». */
  static windowed(clock: () => number): MemoryMessenger {
    return new MemoryMessenger({ capabilities: WINDOWED_CAPABILITIES, clock });
  }

  /** Собеседник написал: окно открыто с `clock()`. */
  heard(peer: string): void {
    this.contacts.set(peer, this.clock());
  }

  /** Следующая операция не дойдёт с этой причиной. */
  failNext(reason: UndeliveredReason): void {
    this.failure = reason;
  }

  /** Беседа глазами собеседника: строка на каждое новое сообщение, по порядку появления; правки и уход — из журнала. */
  chat(peer: string): readonly ChatLine[] {
    const lines = new Map<MessageHandle, ChatLine>();
    for (const entry of this.journal) {
      if (
        entry.op === 'community' ||
        entry.op === 'topic' ||
        entry.peer !== peer
      )
        continue;
      if (entry.op === 'sent') {
        const { handle, message } = entry;
        lines.set(handle, { handle, message, edits: 0, retired: false });
        continue;
      }
      if (entry.op !== 'edited' && entry.op !== 'retired') continue;
      const line = lines.get(entry.handle);
      if (line === undefined) continue;
      lines.set(
        entry.handle,
        entry.op === 'edited'
          ? { ...line, message: entry.message, edits: line.edits + 1 }
          : MemoryMessenger.retired(line, entry.chosen),
      );
    }
    return [...lines.values()];
  }

  async show(
    peer: string,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<MessageHandle>> {
    const refused = this.refused(peer, message, this.initiative(peer, send));
    if (refused !== undefined) return this.undelivered('show', peer, refused);
    return ok(this.sent('show', peer, message));
  }

  async update(
    peer: string,
    handle: MessageHandle,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<Updated>> {
    const initiative = this.initiative(peer, send);
    const refused = this.refused(peer, message, initiative);
    if (refused !== undefined) return this.undelivered('update', peer, refused);
    if (!this.capabilities.edit || this.owners.get(handle) !== peer)
      return ok({ handle: this.sent('update', peer, message), edited: false });
    this.journal.push({ op: 'edited', peer, handle, message });
    return ok({ handle, edited: true });
  }

  async retire(
    peer: string,
    handle: MessageHandle,
    message: Message,
    chosen?: string,
  ): Promise<Delivery<void>> {
    const refused = this.refused(peer, message, false);
    if (refused !== undefined) return this.undelivered('retire', peer, refused);
    if (this.capabilities.edit)
      this.journal.push({
        op: 'retired',
        peer,
        handle,
        message,
        ...(chosen === undefined ? {} : { chosen }),
      });
    return ok();
  }

  async answer(
    peer: string,
    press: string,
    text?: string,
  ): Promise<Delivery<void>> {
    this.heard(peer);
    const refused = this.takeFailure() ?? this.answerRejected(text);
    if (refused !== undefined) return this.undelivered('answer', peer, refused);
    if (this.capabilities.pressAnswer !== undefined)
      this.journal.push({
        op: 'answered',
        peer,
        press,
        ...(text === undefined ? {} : { text }),
      });
    return ok();
  }

  async notify(
    peer: string,
    message: Message,
    send?: Pick<SendOptions, 'silent'>,
  ): Promise<Delivery<MessageHandle>> {
    const refused = this.refused(peer, message, true);
    if (refused !== undefined) return this.undelivered('notify', peer, refused);
    return ok(this.sent('notify', peer, message, send?.silent));
  }

  /** Удаление сообщения собеседника: заданный сбой — недоставка; иначе запись `erased`. */
  private async eraseMessage(
    peer: string,
    handle: MessageHandle,
  ): Promise<Delivery<void>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return this.undelivered('erase', peer, failure);
    this.journal.push({ op: 'erased', peer, handle });
    return ok();
  }

  /** Темы сообщества: по порядку создания, с названием и сообщениями; копия хранилища. */
  topics(community: string): readonly TopicLine[] {
    return (this.topicStore.get(community) ?? []).map((topic) => ({
      handle: topic.handle,
      title: topic.title,
      messages: [...topic.messages],
    }));
  }

  /** Операция сообщества: заданный сбой — недоставка без записи; иначе запись `community`. */
  private async operate(
    operation: keyof CommunityPort,
    community: string,
    member: string,
  ): Promise<Delivery<void>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return err({ reason: failure });
    this.journal.push({ op: 'community', operation, community, member });
    return ok();
  }

  /** Создание темы: handle `t<N>` и запись `topic`; название сверх предела — `rejected` без записи. */
  private async addTopic(
    community: string,
    title: string,
  ): Promise<Delivery<TopicHandle>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return err({ reason: failure });
    if (!this.topicFits(title)) return err({ reason: 'rejected' });
    this.topicsShown += 1;
    const handle = `t${this.topicsShown}`;
    this.topicLines(community).push({ handle, title, messages: [] });
    this.journal.push({
      op: 'topic',
      operation: 'createTopic',
      community,
      title,
    });
    return ok(handle);
  }

  /** Переименование: неизвестная тема — `rejected` без записи; прежнее название — тоже `ok`. */
  private async renameTopic(
    community: string,
    topic: TopicHandle,
    title: string,
  ): Promise<Delivery<void>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return err({ reason: failure });
    if (!this.topicFits(title)) return err({ reason: 'rejected' });
    const stored = this.topicOf(community, topic);
    if (stored === undefined) return err({ reason: 'rejected' });
    stored.title = title;
    this.journal.push({
      op: 'topic',
      operation: 'renameTopic',
      community,
      topic,
      title,
    });
    return ok();
  }

  /** Удаление: неизвестная или уже удалённая тема — `ok`, повтор безопасен (идемпотентность мессенджера). */
  private async deleteTopic(
    community: string,
    topic: TopicHandle,
  ): Promise<Delivery<void>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return err({ reason: failure });
    const lines = this.topicLines(community);
    const index = lines.findIndex((candidate) => candidate.handle === topic);
    if (index >= 0) lines.splice(index, 1);
    this.journal.push({
      op: 'topic',
      operation: 'deleteTopic',
      community,
      topic,
    });
    return ok();
  }

  /** Запись в тему: неизвестная или удалённая тема — `rejected` без записи. */
  private async writeTopic(
    community: string,
    topic: TopicHandle,
    message: Message,
  ): Promise<Delivery<void>> {
    const failure = this.takeFailure();
    if (failure !== undefined) return err({ reason: failure });
    const stored = this.topicOf(community, topic);
    if (stored === undefined) return err({ reason: 'rejected' });
    // Сообщение в тему проходит те же проверки, что и показ: страж лимитов
    // и безопасность адреса — на краю мессенджера (D-UI-142).
    if (!this.fits(message)) return err({ reason: 'rejected' });
    stored.messages = [...stored.messages, message];
    this.journal.push({
      op: 'topic',
      operation: 'writeTopic',
      community,
      topic,
      message,
    });
    return ok();
  }

  /** Название темы в пределах лимита мессенджера. */
  private topicFits(title: string): boolean {
    return (
      this.titleLimit !== undefined &&
      this.titleLimit.ofString(title) <= this.titleMax
    );
  }

  /** Темы сообщества в хранилище; нет — пустое. */
  private topicLines(community: string): StoredTopic[] {
    const existing = this.topicStore.get(community);
    if (existing !== undefined) return existing;
    const created: StoredTopic[] = [];
    this.topicStore.set(community, created);
    return created;
  }

  /** Тема сообщества по handle; нет — `undefined`. */
  private topicOf(
    community: string,
    topic: TopicHandle,
  ): StoredTopic | undefined {
    return this.topicLines(community).find(
      (candidate) => candidate.handle === topic,
    );
  }

  /** Признак инициативы; ответ собеседнику — контакт, он открывает окно. */
  private initiative(peer: string, send: SendOptions | undefined): boolean {
    const initiative = send?.initiative === true;
    if (!initiative) this.heard(peer);
    return initiative;
  }

  /** Причина недоставки: заданный сбой, закрытое окно, сообщение сверх лимитов. */
  private refused(
    peer: string,
    message: Message,
    initiative: boolean,
  ): UndeliveredReason | undefined {
    const failure = this.takeFailure();
    if (failure !== undefined) return failure;
    if (initiative && !this.windowOpen(peer)) return 'window';
    return this.fits(message) ? undefined : 'rejected';
  }

  private takeFailure(): UndeliveredReason | undefined {
    const failure = this.failure;
    this.failure = undefined;
    return failure;
  }

  private windowOpen(peer: string): boolean {
    const { initiative } = this.capabilities;
    const contact = this.contacts.get(peer);
    switch (initiative.kind) {
      case 'always':
        return true;
      case 'afterContact':
        return contact !== undefined;
      case 'window':
        return contact !== undefined && this.clock() - contact < initiative.ms;
      default:
        return this.unknownInitiative(initiative);
    }
  }

  /** Сообщение доставимо как есть: страж бы его не изменил, и оно не пустое. */
  private fits(message: Message): boolean {
    const { ref } = this.capabilities.options;
    if (message.options.some((option) => option.ref.length > ref)) return false;
    if (message.links?.some((link) => !ExternalUrl.isSafe(link.url)) === true) {
      return false;
    }
    if (this.fit.message(message).cuts.length > 0) return false;
    return message.options.length > 0 || PlainText.of(message.text) !== '';
  }

  private answerRejected(text: string | undefined): 'rejected' | undefined {
    if (text === undefined) return undefined;
    return this.fit.answer(text).cuts.length > 0 ? 'rejected' : undefined;
  }

  private sent(
    via: 'show' | 'update' | 'notify',
    peer: string,
    message: Message,
    silent?: boolean,
  ): MessageHandle {
    this.shown += 1;
    const handle = `${HANDLE_PREFIX}${this.shown}`;
    this.owners.set(handle, peer);
    this.journal.push({
      op: 'sent',
      via,
      peer,
      handle,
      message,
      ...(silent === true ? { silent } : {}),
    });
    return handle;
  }

  private undelivered(
    via: MemoryOperation,
    peer: string,
    reason: UndeliveredReason,
  ): Delivery<never> {
    this.journal.push({ op: 'undelivered', via, peer, reason });
    return err({ reason });
  }

  /** Строка после ухода: `chosen` — из последней записи ухода. */
  private static retired(line: ChatLine, chosen: string | undefined): ChatLine {
    const { handle, message, edits } = line;
    const base = { handle, message, edits, retired: true };
    return chosen === undefined ? base : { ...base, chosen };
  }

  private unknownInitiative(initiative: never): never {
    throw new Error(`неизвестный вид инициативы: ${String(initiative)}`);
  }
}
