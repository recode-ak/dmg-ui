import { err, ok } from 'dmg-core';
import type {
  CommunityPort,
  Delivery,
  Message,
  TopicHandle,
  Undelivered,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';
import type { BotApi } from '../bot-api/bot-api.types';
import type { BotApiCaller } from '../bot-api/bot-api-caller';
import type { BotApiOutcome } from '../bot-api/bot-api-caller.types';
import type { BotApiFailure } from '../bot-api/bot-api-failure';
import { CreatedTopicSchema } from '../bot-api/bot-api-schema';
import { NO_PREVIEW } from '../messenger/telegram.const';
import { telegramInteger, telegramTopic } from '../messenger/telegram-integer';
import { TelegramText } from '../messenger/telegram-text';
import type { TelegramLog } from '../telegram-log';
import type { TelegramOperation } from '../telegram-log.types';
import {
  EXCLUDE_BAN_SECONDS,
  GENERAL_TOPIC,
  MIN_UNIX_SECONDS,
} from './telegram-community.const';
import type {
  CommunityTarget,
  TelegramCommunitySpec,
} from './telegram-community.types';

const REJECTED = err({ reason: 'rejected' as const });
const UNAVAILABLE = err({ reason: 'unavailable' as const });

/**
 * Операции группы и тем Telegram поверх порта Bot API (D-UI-65, D-UI-140,
 * D-UI-141). `exclude` — бан на 5 минут (`until_date` — страховка от вечного
 * бана, срок проверен: неверные часы — отказ без вызова) и `unban` с
 * `only_if_banned`; `approve` и `decline` — принятие и отклонение заявки;
 * `invite` не объявлена — отказ без вызова. Handle группы — каноническое
 * целое < 0, участник — > 0, тема — > 0, иначе отказ без вызова. Тема General
 * (`'1'`) не удаляется и не переименовывается, а запись в неё — обычное
 * сообщение без `message_thread_id`. Идемпотентность на стороне Telegram:
 * удаление уже удалённой темы и переименование тем же названием — `ok`.
 * Не бросает (ERR-01); лог без id и названий (ERR-07).
 */
export class TelegramCommunity implements CommunityPort {
  private readonly api: BotApi;
  private readonly caller: BotApiCaller;
  private readonly log: TelegramLog;
  private readonly now: () => number;

  constructor(spec: TelegramCommunitySpec) {
    this.api = spec.api;
    this.caller = spec.caller;
    this.log = spec.log;
    this.now = spec.now;
  }

  async exclude(community: string, member: string): Promise<Delivery<void>> {
    const target = this.target('exclude', community, member);
    if (target === undefined) return REJECTED;
    const until = Math.floor(this.now() / 1000) + EXCLUDE_BAN_SECONDS;
    if (!Number.isSafeInteger(until) || until <= MIN_UNIX_SECONDS) {
      this.log.badClock('exclude');
      return REJECTED;
    }
    const ban = await this.caller.call(
      'banChatMember',
      () => this.api.banChatMember({ ...target, until_date: until }),
      'exclude',
    );
    const banned = TelegramCommunity.settled(ban);
    if (!banned.ok) return banned;
    const unban = await this.caller.call(
      'unbanChatMember',
      () => this.api.unbanChatMember({ ...target, only_if_banned: true }),
      'exclude',
    );
    return TelegramCommunity.settled(unban);
  }

  async approve(community: string, member: string): Promise<Delivery<void>> {
    const target = this.target('approve', community, member);
    if (target === undefined) return REJECTED;
    const outcome = await this.caller.call(
      'approveChatJoinRequest',
      () => this.api.approveChatJoinRequest(target),
      'approve',
    );
    return TelegramCommunity.settled(outcome);
  }

  // biome-ignore lint/correctness/noUnusedFunctionParameters: порт требует метод, Telegram `invite` не объявляет — адрес не читается
  async invite(community: string, member: string): Promise<Delivery<void>> {
    this.log.notDeclared('invite');
    return REJECTED;
  }

  async decline(community: string, member: string): Promise<Delivery<void>> {
    const target = this.target('decline', community, member);
    if (target === undefined) return REJECTED;
    const outcome = await this.caller.call(
      'declineChatJoinRequest',
      () => this.api.declineChatJoinRequest(target),
      'decline',
    );
    return TelegramCommunity.settled(outcome);
  }

  async createTopic(
    community: string,
    title: string,
  ): Promise<Delivery<TopicHandle>> {
    const chat = this.chat('createTopic', community);
    if (chat === undefined) return REJECTED;
    const outcome = await this.caller.call(
      'createForumTopic',
      () => this.api.createForumTopic({ chat_id: chat, name: title }),
      'createTopic',
    );
    switch (outcome.kind) {
      case 'done': {
        const created = v.safeParse(CreatedTopicSchema, outcome.result);
        if (created.success)
          return ok(`${chat}:${created.output.message_thread_id}`);
        this.log.badResult('createForumTopic', 'createTopic');
        return UNAVAILABLE;
      }
      case 'refused':
        return err(TelegramCommunity.refusal(outcome.failure));
      case 'failed':
        return UNAVAILABLE;
      default:
        outcome satisfies never;
        return UNAVAILABLE;
    }
  }

  async renameTopic(
    community: string,
    topic: TopicHandle,
    title: string,
  ): Promise<Delivery<void>> {
    const chat = this.chat('renameTopic', community);
    if (chat === undefined) return REJECTED;
    const id = this.topicNumber('renameTopic', chat, topic);
    if (id === undefined) return REJECTED;
    if (id === GENERAL_TOPIC) {
      this.log.generalTopic('renameTopic');
      return REJECTED;
    }
    const outcome = await this.caller.call(
      'editForumTopic',
      () =>
        this.api.editForumTopic({
          chat_id: chat,
          message_thread_id: id,
          name: title,
        }),
      'renameTopic',
    );
    return TelegramCommunity.topicSettled(outcome, 'notModified');
  }

  async deleteTopic(
    community: string,
    topic: TopicHandle,
  ): Promise<Delivery<void>> {
    const chat = this.chat('deleteTopic', community);
    if (chat === undefined) return REJECTED;
    const id = this.topicNumber('deleteTopic', chat, topic);
    if (id === undefined) return REJECTED;
    if (id === GENERAL_TOPIC) {
      this.log.generalTopic('deleteTopic');
      return REJECTED;
    }
    const outcome = await this.caller.call(
      'deleteForumTopic',
      () => this.api.deleteForumTopic({ chat_id: chat, message_thread_id: id }),
      'deleteTopic',
    );
    return TelegramCommunity.topicSettled(outcome, 'notFound');
  }

  async writeTopic(
    community: string,
    topic: TopicHandle,
    message: Message,
  ): Promise<Delivery<void>> {
    const chat = this.chat('writeTopic', community);
    if (chat === undefined) return REJECTED;
    const id = this.topicNumber('writeTopic', chat, topic);
    if (id === undefined) return REJECTED;
    const shown = TelegramText.of(message.text);
    const outcome = await this.caller.call(
      'sendMessage',
      () =>
        this.api.sendMessage({
          chat_id: chat,
          ...(id === GENERAL_TOPIC ? {} : { message_thread_id: id }),
          text: shown.text,
          ...(shown.entities.length > 0 ? { entities: shown.entities } : {}),
          link_preview_options: NO_PREVIEW,
        }),
      'writeTopic',
    );
    return TelegramCommunity.settled(outcome);
  }

  /** Чат группы или `undefined` с записью `error`: handle не отрицательное целое — без вызова API. */
  private chat(
    operation: TelegramOperation,
    community: string,
  ): number | undefined {
    const chat = telegramInteger(community, 'negative');
    if (chat === undefined) {
      this.log.badTarget(operation, 'community');
      return undefined;
    }
    return chat;
  }

  /**
   * Номер темы из handle `<chat_id>:<thread_id>` или `undefined` с записью
   * `error`: формат не тот или чужая группа — вызова API нет. Номер темы
   * уникален только в группе, и без сверки смена группы окружения удалила бы
   * или переписала чужую тему (D-UI-140).
   */
  private topicNumber(
    operation: TelegramOperation,
    chat: number,
    topic: TopicHandle,
  ): number | undefined {
    const parsed = telegramTopic(topic);
    if (parsed === undefined) {
      this.log.badTopic(operation);
      return undefined;
    }
    if (parsed.chat !== chat) {
      this.log.foreignTopic(operation);
      return undefined;
    }
    return parsed.thread;
  }

  /** Адрес операции или `undefined` с записью `error`: handle не по формату — без вызова API. */
  private target(
    operation: TelegramOperation,
    community: string,
    member: string,
  ): CommunityTarget | undefined {
    const chat = telegramInteger(community, 'negative');
    if (chat === undefined) {
      this.log.badTarget(operation, 'community');
      return undefined;
    }
    const user = telegramInteger(member, 'positive');
    if (user === undefined) {
      this.log.badTarget(operation, 'member');
      return undefined;
    }
    return { chat_id: chat, user_id: user };
  }

  /**
   * Итог операции над темой (D-UI-140): идемпотентный отказ «уже так» — `ok`,
   * прочие отказы и сбой — как у `settled`; `ignore` называет свой отказ.
   */
  private static topicSettled(
    outcome: BotApiOutcome,
    ignore: 'notModified' | 'notFound',
  ): Delivery<void> {
    if (outcome.kind !== 'refused') return TelegramCommunity.settled(outcome);
    const { failure } = outcome;
    const already =
      ignore === 'notModified'
        ? failure.topicNotModified()
        : failure.topicNotFound();
    return already ? ok() : err(TelegramCommunity.refusal(failure));
  }

  /** Итог вызова: отказ с новым id группы — `rejected` (запись «перенесена» пишет `BotApiCaller`, DEBT-UI-27). */
  private static settled(outcome: BotApiOutcome): Delivery<void> {
    switch (outcome.kind) {
      case 'done':
        return ok();
      case 'refused':
        return err(TelegramCommunity.refusal(outcome.failure));
      case 'failed':
        return UNAVAILABLE;
      default:
        outcome satisfies never;
        return UNAVAILABLE;
    }
  }

  /** Причина недоставки отказа Bot API: перенос группы — `rejected` без нового адреса (DEBT-UI-27). */
  private static refusal(failure: BotApiFailure): Undelivered {
    return failure.migrated()
      ? { reason: 'rejected' }
      : { reason: failure.reason() };
  }
}
