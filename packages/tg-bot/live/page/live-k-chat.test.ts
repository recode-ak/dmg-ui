import { describe, expect, test } from 'bun:test';
import { KChat } from './live-k-chat';

/** Документ, где есть только элементы по селекторам с началом `prefix`. */
const only = (prefix: string) =>
  ({
    querySelector: (selector: string) =>
      selector.startsWith(prefix) ? {} : null,
  }) as unknown as Document;

describe('KChat — части открытого чата', () => {
  test('лента, поле, кнопка отправки, заголовок — все внутри .chat.active', () => {
    expect(KChat.missing(only('.chat.active '))).toEqual([]);
  });

  test('без открытого чата самопроверка называет каждую часть', () => {
    expect(KChat.missing(only('.bubbles-inner')).map(KChat.describe)).toEqual([
      'лента открытого чата (.chat.active .bubbles-inner)',
      'поле ввода открытого чата (.chat.active .input-message-input[contenteditable="true"])',
      'кнопка отправки открытого чата (.chat.active .btn-send)',
      'заголовок открытого чата (.chat.active .chat-info .peer-title)',
    ]);
  });
});
