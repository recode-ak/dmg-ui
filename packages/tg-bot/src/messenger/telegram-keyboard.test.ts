import { describe, expect, test } from 'bun:test';
import { TELEGRAM_LIMITS } from './telegram.const';
import { TelegramKeyboard } from './telegram-keyboard';

// Инлайн-клавиатура из вариантов сообщения (D-UI-61, D-UI-137): ряды по ключу
// `row` (не больше `TELEGRAM_LIMITS.row` кнопок в ряду), вариант без ключа — своя
// строка; `text` — подпись как есть, `callback_data` — ссылка беседы как есть.

describe('TelegramKeyboard', () => {
  test('без ключа ряда — своя строка у каждого, в порядке вариантов: text — подпись, callback_data — ссылка', () => {
    expect(
      TelegramKeyboard.of([
        { ref: 'a1', label: 'Создать задачу' },
        { ref: 'b2', label: 'Закрыть' },
        { ref: 'c3', label: 'Назад' },
      ]),
    ).toEqual({
      inline_keyboard: [
        [{ text: 'Создать задачу', callback_data: 'a1' }],
        [{ text: 'Закрыть', callback_data: 'b2' }],
        [{ text: 'Назад', callback_data: 'c3' }],
      ],
    });
  });

  test('подпись со знаками разметки и составными символами — как есть', () => {
    const label = '*Хлеб* [купить] \u{1F44D}\u{1F3FD} <b>';

    expect(TelegramKeyboard.of([{ ref: 'r1', label }])).toEqual({
      inline_keyboard: [[{ text: label, callback_data: 'r1' }]],
    });
  });

  test('без вариантов — пустая клавиатура', () => {
    expect(TelegramKeyboard.of([])).toEqual({ inline_keyboard: [] });
  });

  test('акцент → style: primary — primary, positive — success, danger — danger', () => {
    expect(
      TelegramKeyboard.of([
        { ref: 'a1', label: 'Главное', accent: 'primary' },
        { ref: 'b2', label: 'Выполнить', accent: 'positive' },
        { ref: 'c3', label: 'Удалить', accent: 'danger' },
      ]),
    ).toEqual({
      inline_keyboard: [
        [{ text: 'Главное', callback_data: 'a1', style: 'primary' }],
        [{ text: 'Выполнить', callback_data: 'b2', style: 'success' }],
        [{ text: 'Удалить', callback_data: 'c3', style: 'danger' }],
      ],
    });
  });

  test('без акцента поля style нет вовсе, не `style: undefined`', () => {
    const button = TelegramKeyboard.of([
      { ref: 'a1', label: 'Назад' },
      { ref: 'b2', label: 'Удалить', accent: 'danger' },
    ]).inline_keyboard[0]?.[0];

    expect(Object.keys(button!).sort()).toEqual(['callback_data', 'text']);
  });

  describe('ряды по ключу row', () => {
    test('соседние варианты с одним ключом — одна строка, прочие — своими строками', () => {
      expect(
        TelegramKeyboard.of([
          { ref: 'a1', label: 'Один', row: 'scale' },
          { ref: 'b2', label: 'Два', row: 'scale' },
          { ref: 'c3', label: 'Три', row: 'scale' },
          { ref: 'd4', label: 'Ещё' },
          { ref: 'e5', label: 'Назад', row: 'nav' },
          { ref: 'f6', label: 'Отмена', row: 'nav' },
        ]),
      ).toEqual({
        inline_keyboard: [
          [
            { text: 'Один', callback_data: 'a1' },
            { text: 'Два', callback_data: 'b2' },
            { text: 'Три', callback_data: 'c3' },
          ],
          [{ text: 'Ещё', callback_data: 'd4' }],
          [
            { text: 'Назад', callback_data: 'e5' },
            { text: 'Отмена', callback_data: 'f6' },
          ],
        ],
      });
    });

    test('несоседние варианты с одним ключом — разные строки', () => {
      const rows = TelegramKeyboard.of([
        { ref: 'a1', label: 'А', row: 'nav' },
        { ref: 'b2', label: 'Б' },
        { ref: 'c3', label: 'В', row: 'nav' },
      ]).inline_keyboard;

      expect(rows.map((row) => row.length)).toEqual([1, 1, 1]);
    });

    test('предел ряда — 8 кнопок: девять в одном ряду режутся на 8 и 1', () => {
      expect(TELEGRAM_LIMITS.row).toBe(8);
      const options = Array.from({ length: 9 }, (_, i) => ({
        ref: `r${i + 1}`,
        label: `${i + 1}`,
        row: 'scale',
      }));

      const rows = TelegramKeyboard.of(options).inline_keyboard;

      expect(rows.map((row) => row.length)).toEqual([8, 1]);
      expect(rows.flat().map((button) => button.text)).toEqual(
        options.map((one) => one.label),
      );
    });

    test('ровно 8 кнопок в ряду — одна строка', () => {
      const options = Array.from({ length: 8 }, (_, i) => ({
        ref: `r${i + 1}`,
        label: `${i + 1}`,
        row: 'scale',
      }));

      expect(TelegramKeyboard.of(options).inline_keyboard).toHaveLength(1);
    });

    test('акцент в ряду — style у своей кнопки, у соседей поля style нет', () => {
      const [row] = TelegramKeyboard.of([
        { ref: 'a1', label: 'Назад', row: 'nav' },
        { ref: 'b2', label: 'Отменить', accent: 'danger', row: 'nav' },
      ]).inline_keyboard;

      expect(row).toEqual([
        { text: 'Назад', callback_data: 'a1' },
        { text: 'Отменить', callback_data: 'b2', style: 'danger' },
      ]);
      expect(Object.keys(row?.[0] ?? {}).sort()).toEqual([
        'callback_data',
        'text',
      ]);
    });

    test('ключ ряда в кнопку не попадает: только text, callback_data и style', () => {
      const [row] = TelegramKeyboard.of([
        { ref: 'a1', label: 'А', row: 'nav' },
      ]).inline_keyboard;

      expect(Object.keys(row?.[0] ?? {}).sort()).toEqual([
        'callback_data',
        'text',
      ]);
    });
  });
});
