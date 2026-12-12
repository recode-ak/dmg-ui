import { describe, expect, test } from 'bun:test';
import { TextBuilder } from '../message/text-builder';
import type { ComposedMessage } from '../view/view.types';
import { ScreenFingerprint } from './screen-fingerprint';

// Отпечаток показанного вида — SHA-256 (hex) канонического JSON сообщений
// показа по порядку: текст каждого сообщения и его варианты (вид, имя цели,
// подпись). Ссылки вариантов и заметка перед видом в него не входят.

const MESSAGE: ComposedMessage = {
  kind: 'text',
  text: new TextBuilder().bold('Хлеб').text('\nКупить к ужину').build(),
  options: [
    { kind: 'action', name: 'complete', label: 'Выполнить' },
    { kind: 'local', name: 'toggle', label: 'Подробнее' },
    { kind: 'retry', label: 'Повторить' },
  ],
};

const SHOWN: readonly ComposedMessage[] = [MESSAGE];

const fingerprint = (messages: readonly ComposedMessage[]) =>
  ScreenFingerprint.of(messages);

/** Тот же показ, но у единственного сообщения поменяно поле. */
const changed = (
  change: Partial<ComposedMessage>,
): readonly ComposedMessage[] => [{ ...MESSAGE, ...change }];

describe('ScreenFingerprint', () => {
  test('тот же вид — тот же отпечаток', async () => {
    const same: readonly ComposedMessage[] = [
      {
        options: [
          { label: 'Выполнить', name: 'complete', kind: 'action' },
          { label: 'Подробнее', name: 'toggle', kind: 'local' },
          { label: 'Повторить', kind: 'retry' },
        ],
        text: new TextBuilder().bold('Хлеб').text('\nКупить к ужину').build(),
        kind: 'text',
      },
    ];

    const print = await fingerprint(SHOWN);

    expect(print).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint(same)).toBe(print);
    expect(await fingerprint(SHOWN)).toBe(print);
  });

  test('вид без акцента и момента — прежний отпечаток (литерал посчитан до D-UI-66)', async () => {
    // Литерал получен кодом `ScreenFingerprint` на `39a046f^`, до полей акцента и момента.
    expect(await fingerprint(SHOWN)).toBe(
      'c8653c5c0c17ecc218d8330e024f67760654abefd5c8d171c9ce0113f3fc3bae',
    );
  });

  test.each<[string, readonly ComposedMessage[]]>([
    [
      'другой текст',
      changed({ text: TextBuilder.of('Молоко\nКупить к ужину') }),
    ],
    [
      'тот же текст в другом стиле',
      changed({ text: TextBuilder.of('Хлеб\nКупить к ужину') }),
    ],
    [
      'другая подпись варианта',
      changed({
        options: [
          { kind: 'action', name: 'complete', label: 'Готово' },
          ...MESSAGE.options.slice(1),
        ],
      }),
    ],
    ['вариантом меньше', changed({ options: MESSAGE.options.slice(0, 2) })],
    [
      'вариантом больше',
      changed({
        options: [
          ...MESSAGE.options,
          { kind: 'action', name: 'remove', label: 'Удалить' },
        ],
      }),
    ],
    [
      'варианты в другом порядке',
      changed({ options: [...MESSAGE.options].reverse() }),
    ],
    [
      'другое действие с той же подписью',
      changed({
        options: [
          { kind: 'action', name: 'archive', label: 'Выполнить' },
          ...MESSAGE.options.slice(1),
        ],
      }),
    ],
    [
      'другой вид цели с той же подписью и именем',
      changed({
        options: [
          { kind: 'local', name: 'complete', label: 'Выполнить' },
          ...MESSAGE.options.slice(1),
        ],
      }),
    ],
    [
      'сообщением больше',
      [{ kind: 'text', text: TextBuilder.of('Список'), options: [] }, MESSAGE],
    ],
    [
      'тот же текст и варианты двумя сообщениями',
      [
        {
          kind: 'text',
          text: new TextBuilder().bold('Хлеб').build(),
          options: [],
        },
        { ...MESSAGE, text: TextBuilder.of('\nКупить к ужину') },
      ],
    ],
  ])('%s — другой отпечаток', async (_, other) => {
    expect(await fingerprint(other)).not.toBe(await fingerprint(SHOWN));
  });

  test('строки с одной подписью и разными значениями — разные отпечатки; то же значение — тот же', async () => {
    const rowed = (value: string) =>
      changed({
        options: [
          { kind: 'row', name: 'open', value, label: 'Хлеб' },
          ...MESSAGE.options.slice(1),
        ],
      });

    const first = await fingerprint(rowed('b1'));

    expect(first).not.toBe(await fingerprint(rowed('b2')));
    expect(first).toBe(await fingerprint(rowed('b1')));
  });

  test('ссылки и заметка перед видом в отпечаток не входят', async () => {
    const withRefsAndNote = [
      {
        ...MESSAGE,
        note: TextBuilder.of('Экран обновился.'),
        options: MESSAGE.options.map((option, i) => ({
          ...option,
          ref: `abcde${i + 1}`,
        })),
      },
    ];

    expect(await fingerprint(withRefsAndNote)).toBe(await fingerprint(SHOWN));
  });

  describe('кнопки-ссылки (D-UI-142)', () => {
    const JOIN = { label: 'Войти в группу', url: 'https://example.org/join' };
    const HELP = { label: 'Справка', url: 'https://example.org/help' };
    const linked = (links: ComposedMessage['links']) => changed({ links });

    test('пустой список ссылок отпечаток не меняет: он такой же, как у вида без ключа links', async () => {
      expect(await fingerprint(linked([]))).toBe(await fingerprint(SHOWN));
    });

    test('появление ссылки — другой отпечаток; те же ссылки — тот же', async () => {
      const first = await fingerprint(linked([JOIN]));

      expect(first).toMatch(/^[0-9a-f]{64}$/);
      expect(first).not.toBe(await fingerprint(SHOWN));
      expect(await fingerprint(linked([{ ...JOIN }]))).toBe(first);
    });

    test.each<[string, ComposedMessage['links'], ComposedMessage['links']]>([
      ['другая подпись', [JOIN], [{ ...JOIN, label: 'Вступить' }]],
      ['другой адрес', [JOIN], [{ ...JOIN, url: 'https://example.org/other' }]],
      ['ссылкой больше', [JOIN], [JOIN, HELP]],
      ['ссылки в другом порядке', [JOIN, HELP], [HELP, JOIN]],
    ])('%s — другой отпечаток', async (_, before, after) => {
      expect(await fingerprint(linked(after))).not.toBe(
        await fingerprint(linked(before)),
      );
    });

    test('ссылка не сливается с текстом: ссылка «Выполнить» и тот же текст в конце сообщения — разные отпечатки', async () => {
      const asLink = linked([
        { label: 'Выполнить', url: 'https://example.org/x' },
      ]);
      const asText = changed({
        text: [...MESSAGE.text, { text: 'Выполнить', styles: [] }],
      });

      expect(await fingerprint(asLink)).not.toBe(await fingerprint(asText));
    });
  });

  test('смена только акцента варианта — другой отпечаток; тот же акцент — тот же', async () => {
    const withAccent = (accent: 'primary' | 'positive' | 'danger') =>
      changed({
        options: [
          { kind: 'action', name: 'complete', label: 'Выполнить', accent },
          ...MESSAGE.options.slice(1),
        ],
      });

    const positive = await fingerprint(withAccent('positive'));

    expect(positive).not.toBe(await fingerprint(SHOWN));
    expect(positive).not.toBe(await fingerprint(withAccent('danger')));
    expect(positive).toBe(await fingerprint(withAccent('positive')));
  });

  test('ключ ряда варианта (D-UI-148): появление — другой отпечаток; без ряда — прежний', async () => {
    const withRow = (row?: string) =>
      changed({
        options: [
          {
            kind: 'action',
            name: 'complete',
            label: 'Выполнить',
            ...(row === undefined ? {} : { row }),
          },
          ...MESSAGE.options.slice(1),
        ],
      });

    const nav = await fingerprint(withRow('nav'));

    expect(await fingerprint(withRow())).toBe(await fingerprint(SHOWN));
    expect(nav).not.toBe(await fingerprint(SHOWN));
    expect(nav).not.toBe(await fingerprint(withRow('tail')));
    expect(nav).toBe(await fingerprint(withRow('nav')));
  });

  test('ключ ряда у строки действия строки (D-UI-148): появление — другой отпечаток; без ключа — прежний (литерал до правки)', async () => {
    const picks = (row?: string): readonly ComposedMessage[] =>
      changed({
        text: new TextBuilder().text('Вопрос').build(),
        options: ['a', 'b'].map((value, i) => ({
          kind: 'row',
          name: 'pick',
          value,
          label: `${i + 1}`,
          ...(row === undefined ? {} : { row }),
        })),
      });

    const digits = await fingerprint(picks('digits'));

    // Литерал получен кодом `ScreenFingerprint` до ключа ряда у строки.
    expect(await fingerprint(picks())).toBe(
      '7198d60a8cbb2ca573ccdb5c0b716840e3e514a6ed04be1f4740f1e930d07bbe',
    );
    expect(digits).not.toBe(await fingerprint(picks()));
  });

  test('смена только момента — другой отпечаток: время, вид показа, появление и снятие', async () => {
    const at = (moment?: { at: number; show: 'date' | 'time' }) =>
      changed({
        text: [{ text: 'Срок', styles: [], ...(moment && { moment }) }],
      });

    const base = await fingerprint(at({ at: 1_800_000_000, show: 'date' }));

    expect(base).not.toBe(await fingerprint(at()));
    expect(base).not.toBe(
      await fingerprint(at({ at: 1_800_000_060, show: 'date' })),
    );
    expect(base).not.toBe(
      await fingerprint(at({ at: 1_800_000_000, show: 'time' })),
    );
    expect(base).toBe(
      await fingerprint(at({ at: 1_800_000_000, show: 'date' })),
    );
  });
});
