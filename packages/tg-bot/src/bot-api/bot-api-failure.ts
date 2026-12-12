import type { UndeliveredReason } from 'dmg-ui/chat-ui';
import {
  MESSAGE_NOT_FOUND,
  NOT_MODIFIED,
  TOPIC_NOT_FOUND,
  TOPIC_NOT_MODIFIED,
} from './bot-api.const';
import type { BotApiRefusal } from './bot-api.types';

/**
 * Разбор отказа Bot API (D-UI-61): 403 — собеседник запретил, 429 и 5xx —
 * временно (повтора по `retry_after` нет, DEBT-UI-26), прочее — дефект показа.
 * «message is not modified» — отдельный признак правки «то же»: подстрока
 * без учёта регистра и только у 400 (дословно в Bot API не подтверждена:
 * не распознана — откат новым сообщением, видимый дубль, а не потеря).
 */
export class BotApiFailure {
  constructor(private readonly refusal: BotApiRefusal) {}

  reason(): UndeliveredReason {
    const code = this.refusal.error_code;
    if (code === 403) return 'blocked';
    if (code === 429 || code >= 500) return 'unavailable';
    return 'rejected';
  }

  notModified(): boolean {
    return (
      this.refusal.error_code === 400 &&
      this.refusal.description.toLowerCase().includes(NOT_MODIFIED)
    );
  }

  /**
   * Отказ «имя темы не изменилось» (D-UI-140): повтор переименования
   * идемпотентен — подстрока без учёта регистра и только у 400.
   */
  topicNotModified(): boolean {
    return (
      this.refusal.error_code === 400 &&
      this.refusal.description.toLowerCase().includes(TOPIC_NOT_MODIFIED)
    );
  }

  /**
   * Отказ «такой темы нет» (D-UI-140): удаление уже удалённой темы
   * идемпотентно — подстрока без учёта регистра и только у 400.
   */
  topicNotFound(): boolean {
    if (this.refusal.error_code !== 400) return false;
    const description = this.refusal.description.toLowerCase();
    return TOPIC_NOT_FOUND.some((text) => description.includes(text));
  }

  /**
   * Отказ «сообщения нет» на удалении (D-UI-165): строку уже удалили или
   * апдейт пришёл повтором — подстрока без учёта регистра и только у 400.
   */
  messageNotFound(): boolean {
    return (
      this.refusal.error_code === 400 &&
      this.refusal.description.toLowerCase().includes(MESSAGE_NOT_FOUND)
    );
  }

  /** Отказ с новым id группы: группа стала супергруппой. */
  migrated(): boolean {
    return typeof this.refusal.parameters?.migrate_to_chat_id === 'number';
  }

  /** Код отказа — для лога. */
  code(): number {
    return this.refusal.error_code;
  }

  /** Описание сервера для лога: не длиннее предела, без данных собеседника. */
  description(max: number): string {
    return this.refusal.description.slice(0, max).toWellFormed();
  }
}
