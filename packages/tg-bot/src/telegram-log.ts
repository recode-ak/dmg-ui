import type { CommunitySignal, ConversationSignal } from 'dmg-ui/chat-ui';
import type { ServerContext } from 'dmg-ui/server';
import type { BotApiMethod } from './bot-api/bot-api.types';
import type { BotApiFailure } from './bot-api/bot-api-failure';
import {
  TELEGRAM_CAPABILITIES,
  TELEGRAM_LIMITS,
} from './messenger/telegram.const';
import { LOG_SOURCE, LOG_TEXTS } from './telegram-log.const';
import type { TelegramOperation } from './telegram-log.types';
import type { RefusedUpdate } from './updates/telegram-updates.types';

/**
 * Записи лога пакета Telegram (D-UI-61). В `meta` — имя мессенджера,
 * операция порта, метод Bot API, код отказа, описание сервера (до 200
 * знаков: текст Telegram без данных собеседника), причина отказа и вид апдейта,
 * вид сигнала и имя ошибки: ни id чата и человека, ни `message_id`, ни id
 * нажатия, ни текста, подписей, `callback_data`, `file_id` и текста броска
 * (ERR-07). Успех, «not modified» и апдейт вне диалога не пишутся.
 */
export class TelegramLog {
  constructor(private readonly logger: ServerContext['logger']) {}

  /** Собеседник не целое положительное число: в группу или канал не пишем. */
  badPeer(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.badPeer, { operation, reason: 'peer' });
  }

  /** Группа не отрицательное каноническое целое или участник не положительное: вызова нет. */
  badTarget(
    operation: TelegramOperation,
    subject: 'community' | 'member',
  ): void {
    this.error(LOG_TEXTS.badTarget, { operation, reason: subject });
  }

  /** Handle темы не `<chat_id>:<thread_id>` (D-UI-140): вызова нет, значения не в записи. */
  badTopic(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.badTopic, { operation, reason: 'topic' });
  }

  /**
   * Тема из другой группы: номер темы уникален только в группе, иначе операция
   * удалила бы или переписала чужую тему. Ни handle, ни группы — не в записи.
   */
  foreignTopic(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.foreignTopic, { operation, reason: 'group' });
  }

  /** Тема General: удалять и переименовывать её нельзя, запись в неё — без `message_thread_id`. */
  generalTopic(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.generalTopic, { operation, reason: 'general' });
  }

  /** Операция сообщества, которую Telegram не объявляет: вызова нет. */
  notDeclared(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.notDeclared, { operation, reason: 'operation' });
  }

  /** Срок бана вне допустимого (часы): вызова нет, значения часов в запись не идут. */
  badClock(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.badClock, { operation, reason: 'clock' });
  }

  /** Отказ с новым id группы: одна запись вместо `refused`, id не идёт (DEBT-UI-27). */
  migrated(method: BotApiMethod, operation?: TelegramOperation): void {
    this.warn(LOG_TEXTS.migrated, {
      ...TelegramLog.operation(operation),
      method,
      reason: 'migrated',
    });
  }

  badCallbackData(operation: TelegramOperation): void {
    this.error(LOG_TEXTS.badCallbackData, {
      operation,
      reason: 'callbackData',
    });
  }

  /**
   * Адрес кнопки-ссылки небезопасен: кнопки нет, остальные — на месте.
   * `warn`: экран живёт, ссылку видно только по записи (D-UI-142).
   */
  badUrl(operation: TelegramOperation): void {
    this.warn(LOG_TEXTS.badUrl, { operation, reason: 'url' });
  }

  /** Handle не `message_id`: у `update` — откат новым сообщением (`warn`), у `retire` и `erase` — отказ (`error`). */
  badHandle(operation: 'update' | 'retire' | 'erase'): void {
    const meta = { operation, reason: 'handle' };
    if (operation === 'update') this.warn(LOG_TEXTS.badHandle, meta);
    else this.error(LOG_TEXTS.badHandle, meta);
  }

  refused(
    method: BotApiMethod,
    failure: BotApiFailure,
    operation?: TelegramOperation,
  ): void {
    this.warn(LOG_TEXTS.refused, {
      ...TelegramLog.operation(operation),
      method,
      error_code: failure.code(),
      description: failure.description(TELEGRAM_LIMITS.description),
    });
  }

  /** Бросок порта: имя ошибки без её текста. */
  failed(
    method: BotApiMethod,
    error: unknown,
    operation?: TelegramOperation,
  ): void {
    this.error(LOG_TEXTS.failed, {
      ...TelegramLog.operation(operation),
      method,
      name: TelegramLog.nameOf(error),
    });
  }

  badResult(method: BotApiMethod, operation?: TelegramOperation): void {
    this.error(LOG_TEXTS.badResult, {
      ...TelegramLog.operation(operation),
      method,
      reason: 'result',
    });
  }

  /** Апдейт отвергнут: не по схеме или нарушает допуск диалога; вид апдейта — если известен. */
  refusedUpdate({ reason, update }: RefusedUpdate): void {
    const text =
      reason === 'schema' ? LOG_TEXTS.badUpdate : LOG_TEXTS.refusedUpdate;
    this.warn(text, update === undefined ? { reason } : { reason, update });
  }

  /** `my_chat_member` не про бота проекта: неверный `bot` в спеке или чужой токен; id в запись не идёт. */
  wrongBot(): void {
    this.error(LOG_TEXTS.wrongBot, { reason: 'bot' });
  }

  /** Узел бесед или сообщества бросил: вид сигнала и имя ошибки без её текста. */
  signalFailed(
    kind: ConversationSignal['kind'] | CommunitySignal['kind'],
    error: unknown,
  ): void {
    this.error(LOG_TEXTS.signalFailed, {
      signal: kind,
      name: TelegramLog.nameOf(error),
    });
  }

  private warn(text: string, meta: Record<string, unknown>): void {
    this.logger.warn(LOG_SOURCE, text, this.meta(meta));
  }

  private error(text: string, meta: Record<string, unknown>): void {
    this.logger.error(LOG_SOURCE, text, this.meta(meta));
  }

  private meta(meta: Record<string, unknown>): Record<string, unknown> {
    return { messenger: TELEGRAM_CAPABILITIES.name, ...meta };
  }

  private static operation(
    operation: TelegramOperation | undefined,
  ): Record<string, unknown> {
    return operation === undefined ? {} : { operation };
  }

  private static nameOf(error: unknown): string {
    return error instanceof Error ? error.name : typeof error;
  }
}
