import type { Trace } from 'dmg-core';
import type { NotificationActions } from 'dmg-ui';
import type { DeliveredNotification } from 'dmg-ui/server';
import { LinkText } from '../message/link-text';
import type { Message } from '../message/message.types';
import type { MessengerPort } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { MAX_NOTIFIED } from './conversation.const';
import type { NoticeEntry } from './conversation.types';
import type { ConversationLog } from './conversation-log';
import type { ConversationOutput } from './conversation-output';
import type { ConversationReplies } from './conversation-replies';
import type { RefTable } from './ref-table';
import { SeenIds } from './seen-ids';
import { Sha256 } from './sha256';

/** Части беседы, через которые идёт уведомление. */
type NoticesParts = {
  readonly messenger: MessengerPort;
  readonly peer: string;
  readonly views: AppChatViews;
  readonly refs: RefTable;
  readonly replies: ConversationReplies;
  readonly log: ConversationLog;
  readonly output: ConversationOutput;
  readonly actions: NotificationActions;
};

/**
 * Входящее уведомление беседы (D-UI-56): отсев повтора по событию-причине
 * (память — в снимке), сборка сообщения (кнопки-ссылки — из `outlinks`,
 * без кнопок-ссылок у мессенджера — текстом, D-UI-168), доставка порту
 * `notify`. Живой экран, черновик и путь не трогает; дошедшее сбивает
 * положение места, недошедшее — ни отсева, ни ссылок и действий в таблице.
 * Нажатие действия уведомления (D-UI-147) — ответом на нажатие, тоже без
 * экрана и черновика; сообщение уведомления при этом правится на месте
 * (D-UI-150).
 *
 * @see D-UI-168
 * @see conversation-notices.test.ts
 */
export class ConversationNotices {
  private readonly seen: SeenIds;

  /** `notified` — отсев из снимка. */
  constructor(
    private readonly parts: NoticesParts,
    notified?: readonly string[],
  ) {
    this.seen = new SeenIds(notified, MAX_NOTIFIED);
  }

  /** `repeat` — уже доставлено по этому событию; `undelivered` — порт отказал. Бросок представления — наружу. */
  async deliver(
    n: DeliveredNotification,
  ): Promise<'delivered' | 'repeat' | 'undelivered'> {
    const { messenger, peer, views, refs, replies, log, output } = this.parts;
    // Получатель — сама беседа: в ключ не входит; в снимок идёт хэш, не id события.
    const key = await Sha256.hex(
      JSON.stringify([n.notification, n.cause.eventId]),
    );
    if (this.seen.has(key)) return 'repeat';
    const text = views.notification(n.notification).text(n.data);
    const actions = n.actions.map(({ name, input }) => ({
      notification: n.notification,
      action: name,
      input,
    }));
    const outlinks = (n.outlinks ?? []).map((outlink) => ({
      notification: n.notification,
      ...outlink,
    }));
    const message = this.shown(
      replies.notice(text, n.links, actions, outlinks),
    );
    const links = message.options.map((option) => option.ref);
    let delivery: Awaited<ReturnType<typeof messenger.notify>>;
    try {
      delivery = await messenger.notify(peer, message);
    } catch (error) {
      // Бросок порта: ссылок в таблице не остаётся, бросок идёт к узлу.
      refs.drop(links);
      throw error;
    }
    if (!delivery.ok) {
      refs.drop(links);
      log.undelivered('notify', delivery.error.reason);
      return 'undelivered';
    }
    // Записи действий узнают сообщение: после нажатия его правят на месте (D-UI-150).
    refs.delivered(links, delivery.value);
    // Ключ — после доставки: повтор после недоставки доходит.
    this.seen.accept(key);
    output.knock();
    return 'delivered';
  }

  /**
   * Сообщение для мессенджера: без кнопок-ссылок (`capabilities.links` нет)
   * ссылки уходят в конец текста (`LinkText`, как у показа экрана), ключа
   * `links` нет (D-UI-168).
   */
  private shown(message: Message): Message {
    const links = message.links ?? [];
    if (this.parts.messenger.capabilities.links !== undefined) return message;
    if (links.length === 0) return message;
    // Тот же запас, что у показа экрана (`ScreenComposer`).
    return {
      kind: message.kind,
      text: LinkText.appended(message.text, links),
      options: message.options,
    };
  }

  /**
   * Нажатие действия уведомления: UC от имени человека сессии, ответ на
   * нажатие — `reply` манифеста или текст отказа; действия уже нет в
   * наборе — «кнопка устарела». Успех и ожидаемый отказ (`catches`)
   * закрывают сообщение уведомления (D-UI-150); прочий отказ — нет: повтор
   * возможен.
   */
  async act(entry: NoticeEntry, trace: Trace): Promise<void> {
    const { actions, output } = this.parts;
    const result = await actions.run(entry, trace.toJSON());
    switch (result.kind) {
      case 'done':
        await this.settle(entry, result.reply);
        await output.react(result.reply);
        return;
      case 'refused':
        if (result.refusal.caught)
          await this.settle(entry, result.refusal.text);
        await output.react(result.refusal.text);
        return;
      case 'unknown':
        await output.unknownRef();
        return;
      default: {
        const unknownKind: never = result;
        throw new Error(
          `ConversationNotices: неизвестный исход ${(unknownKind as { kind: string }).kind}`,
        );
      }
    }
  }

  /**
   * Сообщение уведомления после ответа (D-UI-150): у мессенджера с правкой
   * — текст ответа без вариантов и ссылок, ссылки сообщения сняты из таблицы.
   * Сообщение неизвестно (снимок до `0.18.0`) или правки нет — не трогается;
   * правка не дошла — warn, кнопки живы. Мессенджер прислал новое сообщение
   * вместо правки — положение места сбито.
   */
  private async settle(entry: NoticeEntry, text: string): Promise<void> {
    const { messenger, peer, refs, replies, log, output } = this.parts;
    if (entry.message === undefined || !messenger.capabilities.edit) return;
    const updated = await messenger.update(
      peer,
      entry.message.handle,
      replies.note(text),
    );
    if (!updated.ok) {
      log.undelivered('update', updated.error.reason);
      return;
    }
    refs.drop(entry.message.refs);
    if (!updated.value.edited) output.knock();
  }

  /** Для снимка: ключи отсева, старые первыми. */
  toJSON(): readonly string[] {
    return this.seen.toJSON();
  }
}
