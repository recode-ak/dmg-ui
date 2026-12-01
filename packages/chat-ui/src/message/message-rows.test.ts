import { describe, expect, test } from 'bun:test';
import type { MessageOption } from './message.types';
import { MessageRows } from './message-rows';

// Группировка вариантов сообщения в ряды (D-UI-137): соседние варианты с одним
// ключом `row` — один ряд, без ключа — своя строка; несоседние с одним ключом —
// разные ряды; ряд шире `width` режется на куски по `width`. Порядок и число
// вариантов не меняются — ряды только раскладка.

const option = (n: number, row?: string): MessageOption => ({
  ref: `r${n}`,
  label: `Вариант ${n}`,
  ...(row === undefined ? {} : { row }),
});

/** Ряды как списки ссылок — так ряд читается в тесте. */
const refs = (rows: readonly (readonly MessageOption[])[]): string[][] =>
  rows.map((row) => row.map((one) => one.ref));

describe('MessageRows.of', () => {
  test('без вариантов — рядов нет', () => {
    expect(MessageRows.of([])).toEqual([]);
  });

  test('без ключей — столбец: каждый вариант в своей строке, порядок прежний', () => {
    const options = [option(1), option(2), option(3)];

    expect(refs(MessageRows.of(options))).toEqual([['r1'], ['r2'], ['r3']]);
  });

  test('соседние варианты с одним ключом — один ряд', () => {
    const options = [option(1, 'nav'), option(2, 'nav'), option(3, 'nav')];

    expect(refs(MessageRows.of(options))).toEqual([['r1', 'r2', 'r3']]);
  });

  test('варианты без ключа и ряд вперемежку: ряд на своём месте, прочие по одному', () => {
    const options = [
      option(1),
      option(2, 'choices'),
      option(3, 'choices'),
      option(4),
      option(5, 'nav'),
      option(6, 'nav'),
    ];

    expect(refs(MessageRows.of(options))).toEqual([
      ['r1'],
      ['r2', 'r3'],
      ['r4'],
      ['r5', 'r6'],
    ]);
  });

  test('соседние ряды с разными ключами — разные ряды', () => {
    const options = [option(1, 'a'), option(2, 'a'), option(3, 'b')];

    expect(refs(MessageRows.of(options))).toEqual([['r1', 'r2'], ['r3']]);
  });

  test('несоседние варианты с одним ключом — разные ряды: ключ не собирает их через чужие', () => {
    const options = [option(1, 'nav'), option(2), option(3, 'nav')];

    expect(refs(MessageRows.of(options))).toEqual([['r1'], ['r2'], ['r3']]);
  });

  test('одиночный вариант с ключом — ряд из одного', () => {
    expect(refs(MessageRows.of([option(1, 'nav')]))).toEqual([['r1']]);
  });

  test('варианты в ряду — те же объекты: подпись, ссылка и ключ не меняются', () => {
    const options = [option(1, 'nav'), option(2, 'nav')];

    const [row] = MessageRows.of(options);

    expect(row).toEqual(options);
  });

  describe('предел ширины ряда', () => {
    test('ряд шире width режется на куски по width, последний короче', () => {
      const options = [1, 2, 3, 4, 5].map((n) => option(n, 'scale'));

      expect(refs(MessageRows.of(options, 2))).toEqual([
        ['r1', 'r2'],
        ['r3', 'r4'],
        ['r5'],
      ]);
    });

    test('ряд ровно в width — не режется', () => {
      const options = [1, 2, 3].map((n) => option(n, 'nav'));

      expect(refs(MessageRows.of(options, 3))).toEqual([['r1', 'r2', 'r3']]);
    });

    test('width больше ряда — не режется', () => {
      const options = [1, 2].map((n) => option(n, 'nav'));

      expect(refs(MessageRows.of(options, 8))).toEqual([['r1', 'r2']]);
    });

    test('width не задан — без резки: ряд из девяти кнопок цел', () => {
      const options = Array.from({ length: 9 }, (_, i) =>
        option(i + 1, 'wide'),
      );

      expect(MessageRows.of(options)).toHaveLength(1);
      expect(MessageRows.of(options)[0]).toHaveLength(9);
    });

    test('резка не склеивает куски соседних рядов и не трогает варианты без ключа', () => {
      const options = [
        option(1, 'a'),
        option(2, 'a'),
        option(3, 'a'),
        option(4, 'b'),
        option(5),
      ];

      expect(refs(MessageRows.of(options, 2))).toEqual([
        ['r1', 'r2'],
        ['r3'],
        ['r4'],
        ['r5'],
      ]);
    });

    test('число и порядок вариантов после резки прежние', () => {
      const options = [1, 2, 3, 4, 5].map((n) => option(n, 'scale'));

      const flat = MessageRows.of(options, 2).flat();

      expect(flat).toEqual(options);
    });
  });

  describe('пустой ключ ряда — дефект', () => {
    test('пустая строка вместо ключа — бросок', () => {
      expect(() => MessageRows.of([option(1, '')])).toThrow('MessageRows');
    });

    test('текст броска без данных: подписи и ссылки варианта в нём нет (ERR-06)', () => {
      const secret: MessageOption = {
        ref: 'r-ref',
        label: 'Секретная подпись',
        row: '',
      };

      try {
        MessageRows.of([secret]);
        throw new Error('бросок не случился');
      } catch (error) {
        const text = error instanceof Error ? error.message : '';
        expect(text).not.toContain('Секретная подпись');
        expect(text).not.toContain('r-ref');
        expect(text).toContain('MessageRows');
      }
    });

    test('пустой ключ у не первого варианта — тоже бросок', () => {
      expect(() =>
        MessageRows.of([option(1, 'nav'), option(2, 'nav'), option(3, '')]),
      ).toThrow('MessageRows');
    });
  });
});
