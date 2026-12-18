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

describe('KChat — отправка', () => {
  test('после отправки лента открытого чата прокручена вниз, скрытого — нет', async () => {
    const open = { scrollTop: 0, scrollHeight: 500 };
    const hidden = { scrollTop: 0, scrollHeight: 300 };
    let sent = 0;
    const doc = {
      querySelector: (selector: string) => {
        if (selector.endsWith('.scrollable-y')) {
          return selector.startsWith('.chat.active ') ? open : hidden;
        }
        if (selector.includes('.input-message-input')) return { focus() {} };
        if (selector.includes('.btn-send')) {
          return {
            click() {
              sent += 1;
            },
          };
        }
        return null;
      },
      execCommand: () => true,
    } as unknown as Document;
    const chat = new KChat(doc, { now: () => 0, sleep: async () => {} });

    await chat.send('/start');

    expect([sent, open.scrollTop, hidden.scrollTop]).toEqual([1, 500, 0]);
  });
});
