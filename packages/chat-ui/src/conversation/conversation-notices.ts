import type { Trace } from 'dmg-core';
import { FORM_TEXTS, type NotificationActions } from 'dmg-ui';
import type { DeliveredNotification } from 'dmg-ui/server';
import { LinkText } from '../message/link-text';
import type { Message } from '../message/message.types';
import type { MessengerPort, SendOptions } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { MAX_NOTIFIED } from './conversation.const';
import type { NoticeEntry, NoticeSettled } from './conversation.types';
import type { ConversationLog } from './conversation-log';
import type { ConversationOutput } from './conversation-output';
import { ConversationReplies } from './conversation-replies';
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
  /** Узел записывает снимок с отметкой дела. */
  readonly begun: () => Promise<void>;
};

/**
 * Входящее уведомление беседы (D-UI-56): отсев повтора по событию-причине
 * (память — в снимке), сборка сообщения (кнопки-ссылки — из `outlinks`,
 * без кнопок-ссылок у мессенджера — текстом, D-UI-168), доставка порту
 * `notify`. Живой экран, черновик и путь не трогает; дошедшее сбивает
 * положение места, недошедшее — ни отсева, ни ссылок и действий в таблице.
 * Нажатие действия уведомления (D-UI-147) — ответом на нажатие, тоже без
 * экрана и черновика; сообщение уведомления при этом правится на месте
 * (D-UI-150). Перед вызовом запись кнопки отмечается в снимке: отметка без
 * ответа значит, что процесс упал посреди дела, — такое нажатие говорит об
 * этом и дела не зовёт, следующее исполняет (D-UI-267).
 *
 * @see D-UI-168
 * @see D-UI-267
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
    send?: Pick<SendOptions, 'silent'>,
  ): Promise<'delivered' | 'repeat' | 'undelivered'> {
    const { messenger, peer, views, refs, replies, log, output } = this.parts;
    // Получатель — сама беседа: в ключ не входит; в снимок идёт хэш, не id события.
    const key = await Sha256.hex(
      JSON.stringify([n.notification, n.cause.eventId]),
    );
    if (this.seen.has(key)) return 'repeat';
    const text = views.notification(n.notification).formatted(n.data);
    // Готовый `reply` (D-UI-175) едет в запись: нажатие покажет его.
    const actions = n.actions.map(({ name, input, reply }) => ({
      notification: n.notification,
      action: name,
      input,
      ...(reply === undefined ? {} : { reply }),
    }));
    const outlinks = (n.outlinks ?? []).map((outlink) => ({
      notification: n.notification,
      ...outlink,
    }));
    const message = this.shown(
      replies.notice(n.notification, text, n.links, actions, outlinks),
    );
    const links = message.options.map((option) => option.ref);
    let delivery: Awaited<ReturnType<typeof messenger.notify>>;
    try {
      delivery = await messenger.notify(peer, message, send);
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
    return this.parts.messenger.capabilities.links === undefined
      ? LinkText.message(message)
      : message;
  }

  /**
   * Нажатие действия уведомления: UC от имени человека сессии, ответ на
   * нажатие — `reply` манифеста (с подстановками — готовый текст записи,
   * D-UI-175) или текст отказа; действия уже нет в
   * наборе — `unknown`: ответ «кнопка устарела» даёт беседа (с живым экраном
   * или без него — D-UI-199). Успех и ожидаемый отказ (`catches`)
   * закрывают сообщение уведомления (D-UI-150); прочий отказ — нет: повтор
   * возможен. Заметка действия, выбранная кодом уведомления, говорит, что
   * ещё изменилось: сообщение правится текстом `reply` и заметки двумя
   * строками, ответ на нажатие — `reply`. Правки не было (мессенджер без
   * неё, запись без сообщения, отказ `update`) — `reply` и заметка новым
   * сообщением (подгонку под лимит делает страж, `MessageFit`), всплывающий
   * ответ — `reply`.
   */
  async act(entry: NoticeEntry, trace: Trace): Promise<'unknown' | undefined> {
    const { actions, output, refs, begun } = this.parts;
    if (entry.begun === true) {
      refs.begun(entry.ref, false);
      await output.react(`${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`);
      return;
    }
    if (entry.settled !== undefined) return this.answer(entry, entry.settled);
    refs.begun(entry.ref, true);
    await begun();
    const result = await actions.run(entry, trace.toJSON());
    // До правки сообщения: она снимает ссылки из таблицы.
    refs.begun(entry.ref, false);
    switch (result.kind) {
      case 'done': {
        const { reply, note } = result;
        return this.answer(entry, {
          reply,
          ...(note === undefined ? {} : { note }),
        });
      }
      case 'refused': {
        const said = ConversationReplies.outcome(result.refusal);
        if (result.refusal.caught) {
          return this.answer(entry, { reply: said });
        }
        await output.react(said);
        return;
      }
      case 'unknown':
        return 'unknown';
      default: {
        const unknownKind: never = result;
        throw new Error(
          `ConversationNotices: неизвестный исход ${(unknownKind as { kind: string }).kind}`,
        );
      }
    }
  }

  /** Текст сообщения после дела: ответ и строка после него. */
  private static text({ reply, note }: NoticeSettled): string {
    return note === undefined ? reply : `${reply}\n${note}`;
  }

  /**
   * Дело кнопки кончено: правка сообщения и ответ на нажатие. Правки не было
   * — заметка действия новым сообщением.
   */
  private async answer(
    entry: NoticeEntry,
    done: NoticeSettled,
  ): Promise<undefined> {
    const { output } = this.parts;
    const { reply, note } = done;
    if ((await this.settle(entry, done)) || note === undefined) {
      await output.react(reply);
      return;
    }
    await output.note(ConversationNotices.text(done));
    output.toast(reply);
  }

  /**
   * Сообщение уведомления после ответа (D-UI-150): у мессенджера с правкой
   * — текст ответа без вариантов и ссылок, ссылки сообщения сняты из таблицы.
   * Сообщение неизвестно (снимок до `0.18.0`) или правки нет — не трогается;
   * правка не дошла — warn, кнопки живы, но дела не зовут: записи сообщения
   * отмечены `settled` до вызова порта, и бросок его не снимает (D-UI-296).
   * Мессенджер прислал новое сообщение
   * вместо правки — положение места сбито. Ответ — прошла ли правка.
   */
  private async settle(
    entry: NoticeEntry,
    done: NoticeSettled,
  ): Promise<boolean> {
    const { messenger, peer, refs, replies, log, output } = this.parts;
    if (entry.message === undefined || !messenger.capabilities.edit)
      return false;
    for (const ref of entry.message.refs) refs.settled(ref, done);
    const updated = await messenger.update(
      peer,
      entry.message.handle,
      replies.note(ConversationNotices.text(done)),
    );
    if (!updated.ok) {
      log.undelivered('update', updated.error.reason);
      return false;
    }
    refs.drop(entry.message.refs);
    if (!updated.value.edited) output.knock();
    return true;
  }

  /** Для снимка: ключи отсева, старые первыми. */
  toJSON(): readonly string[] {
    return this.seen.toJSON();
  }
}
