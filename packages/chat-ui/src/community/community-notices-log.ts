import type { ServerContext } from 'dmg-ui/server';
import { LOG_SOURCE } from '../messenger/messenger.const';
import type {
  LimitName,
  UndeliveredReason,
} from '../messenger/messenger.types';
import { COMMUNITY_TEXTS } from './community.const';

/**
 * Записи лога доставки уведомлений в место. В `meta` — имя мессенджера, `id`
 * уведомления, причина и лимит: ни ключа сообщества, ни handle группы или
 * темы, ни текста, ни данных, ни текста броска (ERR-07). Успех не пишется.
 */
export class CommunityNoticesLog {
  constructor(
    private readonly logger: ServerContext['logger'],
    private readonly messenger: string,
  ) {}

  /**
   * Пишем в тему некуда: мессенджер не объявляет темы или у него нет порта
   * сообщества. `reason` называет, чего не хватает: `capability` — темы,
   * `port` — порта сообщества.
   */
  unsupported(notification: string, reason: 'capability' | 'port'): void {
    this.error(COMMUNITY_TEXTS.noticeUnsupported, notification, reason);
  }

  /** У сообщества нет handle группы: доставки нет, повтор события пройдёт. */
  noHandle(notification: string): void {
    this.warn(COMMUNITY_TEXTS.noticeNoHandle, notification, 'noHandle');
  }

  /** Текст обрезан по лимиту мессенджера; сам текст в запись не идёт. */
  trimmed(notification: string, limit: LimitName): void {
    this.warn(COMMUNITY_TEXTS.noticeTrimmed, notification, 'trimmed', {
      limit,
    });
  }

  /** Порт не доставил: причина недоставки; ключ отсева не принят. */
  undelivered(notification: string, reason: UndeliveredReason): void {
    this.warn(COMMUNITY_TEXTS.noticeUndelivered, notification, reason);
  }

  /** Бросок представления, перевода ключа или порта: имя ошибки без её текста. */
  failed(
    notification: string,
    cause: 'presentation' | 'handles' | 'write',
    error: unknown,
  ): void {
    this.error(COMMUNITY_TEXTS.noticeFailed, notification, cause, {
      name: CommunityNoticesLog.nameOf(error),
    });
  }

  private warn(
    text: string,
    notification: string,
    reason: string,
    extra: Readonly<Record<string, string>> = {},
  ): void {
    this.logger.warn(LOG_SOURCE, text, {
      messenger: this.messenger,
      notification,
      reason,
      ...extra,
    });
  }

  private error(
    text: string,
    notification: string,
    reason: string,
    extra: Readonly<Record<string, string>> = {},
  ): void {
    this.logger.error(LOG_SOURCE, text, {
      messenger: this.messenger,
      notification,
      reason,
      ...extra,
    });
  }

  private static nameOf(error: unknown): string {
    return error instanceof Error ? error.name : typeof error;
  }
}
