import { CoreErrors } from 'dmg-core';
import type { Refusal } from 'dmg-ui';

/**
 * Отказ — не ответ приложения: сервис промолчал или упал. Чтение после него
 * не состоялось, и повторить его есть смысл (D-UI-249). Для чтений не годится
 * `RefusalText.mayHaveRun`: он про то, могло ли записаться действие.
 */
export const unanswered = (refusal: Pick<Refusal, 'code'>): boolean =>
  refusal.code === CoreErrors.SERVICE_UNAVAILABLE.code ||
  refusal.code === CoreErrors.SERVER_INTERNAL.code;
