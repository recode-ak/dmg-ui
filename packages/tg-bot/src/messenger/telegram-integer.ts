import { NEGATIVE_INTEGER, POSITIVE_INTEGER } from './telegram.const';
import type { TelegramTopicHandle } from './telegram-integer.types';

/**
 * Разбор адреса Telegram из строки (D-UI-61): каноническое десятичное целое,
 * безопасное для JS, нужного знака; иначе `undefined`. Единый разбор для
 * мессенджера (собеседник, `message_id`: `positive`) и сообщества (группа:
 * `negative`, участник: `positive`).
 */
export function telegramInteger(
  value: string,
  sign: 'positive' | 'negative',
): number | undefined {
  const pattern = sign === 'positive' ? POSITIVE_INTEGER : NEGATIVE_INTEGER;
  if (!pattern.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

/**
 * Разбор handle темы Telegram (D-UI-140): `<chat_id>:<thread_id>`, оба —
 * канонические целые, группа < 0, тема > 0; иначе `undefined`. Номер темы
 * уникален только в своей группе, поэтому группа — часть handle.
 */
export function telegramTopic(value: string): TelegramTopicHandle | undefined {
  const parts = value.split(':');
  if (parts.length !== 2) return undefined;
  const [chat, thread] = parts;
  const group = telegramInteger(chat ?? '', 'negative');
  const number = telegramInteger(thread ?? '', 'positive');
  if (group === undefined || number === undefined) return undefined;
  return { chat: group, thread: number };
}
