import { describe, expect, test } from 'bun:test';
import { TELEGRAM_CAPABILITIES, TELEGRAM_LIMITS } from './telegram.const';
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

    test('предел ряда — 8 кнопок: девять в одном ряду режутся на 8 и 1', () => {
      expect(TELEGRAM_LIMITS.row).toBe(8);
      // Возможности несут ту же ширину: снимок `DialogRenderer` режет, как клавиатура.
      expect(TELEGRAM_CAPABILITIES.options.row).toBe(TELEGRAM_LIMITS.row);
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

    test('акцент в ряду — style у своей кнопки, у соседей поля style нет', () => {
      const [row] = TelegramKeyboard.of([
        { ref: 'a1', label: 'Назад', row: 'nav' },
        { ref: 'b2', label: 'Отменить', accent: 'danger', row: 'nav' },
      ]).inline_keyboard;

      expect(row).toEqual([
        { text: 'Назад', callback_data: 'a1' },
        { text: 'Отменить', callback_data: 'b2', style: 'danger' },
      ]);
    });
  });
  describe('кнопки-ссылки (D-UI-142)', () => {
    const JOIN = { label: 'Войти в группу', url: 'https://example.org/join' };
    const HELP = { label: 'Справка', url: 'http://example.org/help' };

    test('ссылка — кнопка { text, url } без callback_data, без style', () => {
      const button = TelegramKeyboard.of([], [JOIN]).inline_keyboard[0]?.[0];

      expect(button).toStrictEqual({ text: JOIN.label, url: JOIN.url });
    });

    test('ссылки — первыми рядами над вариантами, по одной в ряду, в порядке ссылок', () => {
      expect(
        TelegramKeyboard.of(
          [
            { ref: 'a1', label: 'Один' },
            { ref: 'b2', label: 'Два', row: 'nav' },
            { ref: 'c3', label: 'Три', row: 'nav' },
          ],
          [JOIN, HELP],
        ),
      ).toEqual({
        inline_keyboard: [
          [{ text: JOIN.label, url: JOIN.url }],
          [{ text: HELP.label, url: HELP.url }],
          [{ text: 'Один', callback_data: 'a1' }],
          [
            { text: 'Два', callback_data: 'b2' },
            { text: 'Три', callback_data: 'c3' },
          ],
        ],
      });
    });

    test('без ссылок и пустой список ссылок — клавиатура как раньше', () => {
      const options = [{ ref: 'a1', label: 'Один' }];

      expect(TelegramKeyboard.of(options, [])).toEqual(
        TelegramKeyboard.of(options),
      );
      expect(TelegramKeyboard.of([], [])).toEqual({ inline_keyboard: [] });
    });

    test('подпись ссылки с составными символами и знаками разметки — как есть', () => {
      const label = '*Войти* [в группу] \u{1F44D}\u{1F3FD} <b>';

      expect(
        TelegramKeyboard.of([], [{ label, url: JOIN.url }]).inline_keyboard,
      ).toEqual([[{ text: label, url: JOIN.url }]]);
    });

    test.each([
      ['tg://resolve', 'tg://resolve?domain=u7_school_bot'],
      ['tg://user', 'tg://user?id=123456'],
      [
        'tg://resolve с допустимым запросом',
        'tg://resolve?domain=u7_bot&start=a-b_1.2=3',
      ],
      ['http', 'http://example.org/'],
      ['https с приглашением', 'https://t.me/+AbCd_123'],
    ])('безопасный адрес (%s) — кнопка есть', (_, url) => {
      expect(
        TelegramKeyboard.of([], [{ label: 'Нажми', url }]).inline_keyboard,
      ).toEqual([[{ text: 'Нажми', url }]]);
    });

    test.each([
      ['tg://login', 'tg://login?token=x'],
      ['tg://proxy', 'tg://proxy?server=x&port=1'],
      ['tg://join', 'tg://join?invite=x'],
      ['tg://resolve с NUL в запросе', 'tg://resolve?domain=a\u0000b'],
      ['tg://user с RLO в запросе', 'tg://user?id=1\u202E2'],
      ['tg://resolve с кириллицей в запросе', 'tg://resolve?domain=\u0430'],
      ['userinfo', 'https://t.me@evil.example/x'],
    ])(
      'небезопасный адрес (%s) — кнопки нет, остальные ссылки и варианты на месте, бросков нет',
      (_, url) => {
        const options = [{ ref: 'a1', label: 'Один' }];

        expect(
          TelegramKeyboard.of(options, [{ label: 'Плохая', url }, HELP]),
        ).toEqual({
          inline_keyboard: [
            [{ text: HELP.label, url: HELP.url }],
            [{ text: 'Один', callback_data: 'a1' }],
          ],
        });
      },
    );

    test('все ссылки небезопасны и вариантов нет — пустая клавиатура', () => {
      expect(
        TelegramKeyboard.of([], [{ label: 'Плохая', url: 'javascript:x' }]),
      ).toEqual({ inline_keyboard: [] });
    });
  });
});
