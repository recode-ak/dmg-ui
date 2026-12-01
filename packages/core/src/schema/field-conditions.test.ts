import { describe, expect, test } from 'bun:test';
import type { FieldCondition } from './field-condition.types';
import { FieldConditions } from './field-conditions';

// Язык условий видимости поля (D-UI-135): разбор данных JSON, ссылки на поля и
// вычисление по значениям. Всё тотально: сырой ввод сервера не роняет разбор.

const filled = (field: string): FieldCondition => ({ field, filled: true });

describe('FieldConditions.parse — данные JSON в условие', () => {
  test.each<[string, FieldCondition]>([
    ['in', { field: 'a', in: ['x', 1, true] }],
    ['filled', { field: 'a', filled: true }],
    ['all', { all: [filled('a'), filled('b')] }],
    ['any', { any: [filled('a'), { field: 'b', in: ['x'] }] }],
    ['not', { not: filled('a') }],
    ['вложенное', { all: [{ not: { any: [filled('a')] } }, filled('b')] }],
  ])('допустимая форма %s разбирается в то же условие', (_, condition) => {
    expect(FieldConditions.parse(condition)).toEqual(condition);
  });

  test('разбор не зависит от прохода через JSON: то, что вернул JSON.parse, тоже разбирается', () => {
    const condition = {
      all: [filled('a'), { not: { field: 'b', in: ['x'] } }],
    };

    expect(
      FieldConditions.parse(JSON.parse(JSON.stringify(condition))),
    ).toEqual(condition);
  });

  test.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['строка', 'a'],
    ['число', 1],
    ['массив', [filled('a')]],
    ['пустой объект', {}],
    ['пустой all', { all: [] }],
    ['пустой any', { any: [] }],
    ['пустой in', { field: 'a', in: [] }],
    ['пустое имя поля', { field: '', filled: true }],
    ['имя поля не строка', { field: 1, filled: true }],
    ['filled не true', { field: 'a', filled: false }],
    ['filled не булево', { field: 'a', filled: 'yes' }],
    ['in не массив', { field: 'a', in: 'x' }],
    ['в in не скаляр', { field: 'a', in: [{}] }],
    ['all не массив', { all: filled('a') }],
    ['неразобранное внутри all', { all: [filled('a'), { bogus: 1 }] }],
    ['неразобранное внутри not', { not: { all: [] } }],
    ['поле без in и filled', { field: 'a' }],
    ['лишний ключ у all', { all: [filled('a')], field: 'b' }],
    ['лишний ключ у in', { field: 'a', in: ['x'], filled: true }],
    ['лишний ключ у filled', { field: 'a', filled: true, in: ['x'] }],
    ['лишний ключ у not', { not: filled('a'), all: [filled('b')] }],
  ])('%s — undefined, без броска', (_, raw) => {
    expect(() => FieldConditions.parse(raw)).not.toThrow();
    expect(FieldConditions.parse(raw)).toBeUndefined();
  });
});

describe('FieldConditions.refs — поля, на которые ссылается условие', () => {
  test('in и filled — одно поле', () => {
    expect(FieldConditions.refs({ field: 'a', in: ['x'] })).toEqual(['a']);
    expect(FieldConditions.refs(filled('b'))).toEqual(['b']);
  });

  test('all, any и not — поля вложенных условий по порядку', () => {
    const condition: FieldCondition = {
      all: [filled('a'), { any: [filled('b'), { not: filled('c') }] }],
    };

    expect(FieldConditions.refs(condition)).toEqual(['a', 'b', 'c']);
  });
});

describe('FieldConditions.holds — вычисление по значениям', () => {
  const holds = (condition: FieldCondition, values: Record<string, unknown>) =>
    FieldConditions.holds(condition, values);

  test.each<[string, FieldCondition, Record<string, unknown>, boolean]>([
    [
      'in: значение среди вариантов',
      { field: 'a', in: ['x', 'y'] },
      { a: 'y' },
      true,
    ],
    [
      'in: значения нет среди вариантов',
      { field: 'a', in: ['x'] },
      { a: 'z' },
      false,
    ],
    ['in: поля нет в значениях', { field: 'a', in: ['x'] }, {}, false],
    ['in: число равно числу', { field: 'a', in: [1] }, { a: 1 }, true],
    ['in: булево равно булеву', { field: 'a', in: [true] }, { a: true }, true],
    [
      'in: false среди вариантов',
      { field: 'a', in: [false] },
      { a: false },
      true,
    ],
  ])('%s', (_, condition, values, expected) => {
    expect(holds(condition, values)).toBe(expected);
  });

  test.each<[string, FieldCondition, Record<string, unknown>]>([
    ['строка «1» не равна числу 1', { field: 'a', in: [1] }, { a: '1' }],
    ['число 1 не равно строке «1»', { field: 'a', in: ['1'] }, { a: 1 }],
    [
      'строка «true» не равна булеву',
      { field: 'a', in: [true] },
      { a: 'true' },
    ],
    ['0 не равно false', { field: 'a', in: [false] }, { a: 0 }],
  ])('in: тип не приводится — %s', (_, condition, values) => {
    expect(holds(condition, values)).toBe(false);
  });

  test.each<[string, FieldCondition, Record<string, unknown>, boolean]>([
    [
      'набор пересекается с вариантами',
      { field: 'a', in: ['x', 'y'] },
      { a: ['y', 'z'] },
      true,
    ],
    [
      'набор не пересекается',
      { field: 'a', in: ['x'] },
      { a: ['y', 'z'] },
      false,
    ],
    ['пустой набор', { field: 'a', in: ['x'] }, { a: [] }, false],
  ])(
    'in у набора: пересечение непусто — %s',
    (_, condition, values, expected) => {
      expect(holds(condition, values)).toBe(expected);
    },
  );

  test.each<[string, Record<string, unknown>, boolean]>([
    ['значение есть', { a: 'x' }, true],
    ['число нуль — значение есть', { a: 0 }, true],
    ['false — значение есть', { a: false }, true],
    ['непустой набор', { a: ['x'] }, true],
    ['пустая строка', { a: '' }, false],
    ['пустой набор', { a: [] }, false],
    ['undefined', { a: undefined }, false],
    ['null', { a: null }, false],
    ['ключа нет', {}, false],
  ])('filled: %s', (_, values, expected) => {
    expect(holds(filled('a'), values)).toBe(expected);
  });

  test('all — все выполнены, any — хотя бы одно, not — наоборот', () => {
    const yes = filled('a');
    const no = filled('b');
    const values = { a: 'x' };

    expect(holds({ all: [yes, yes] }, values)).toBe(true);
    expect(holds({ all: [yes, no] }, values)).toBe(false);
    expect(holds({ any: [no, yes] }, values)).toBe(true);
    expect(holds({ any: [no, no] }, values)).toBe(false);
    expect(holds({ not: no }, values)).toBe(true);
    expect(holds({ not: yes }, values)).toBe(false);
  });

  test('вложенное условие вычисляется по тем же правилам', () => {
    const condition: FieldCondition = {
      all: [{ field: 'kind', in: ['org'] }, { not: filled('closed') }],
    };

    expect(holds(condition, { kind: 'org' })).toBe(true);
    expect(holds(condition, { kind: 'org', closed: true })).toBe(false);
    expect(holds(condition, { kind: 'person' })).toBe(false);
  });

  test.each<[string, unknown]>([
    ['объект', { x: 1 }],
    ['набор объектов', [{ x: 1 }]],
    ['вложенный набор', [['x']]],
    ['NaN', Number.NaN],
    ['бесконечность', Number.POSITIVE_INFINITY],
    ['bigint', 10n],
    ['функция', () => 'x'],
  ])(
    'сырой ввод неподходящей формы (%s) не бросает, условие «не выполнено»',
    (_, value) => {
      const values = { a: value };

      expect(() => holds({ field: 'a', in: ['x', 1] }, values)).not.toThrow();
      expect(holds({ field: 'a', in: ['x', 1] }, values)).toBe(false);
    },
  );

  test('имя из прототипа объекта — не значение поля: «не выполнено»', () => {
    expect(holds(filled('constructor'), {})).toBe(false);
    expect(holds({ field: 'toString', in: ['x'] }, {})).toBe(false);
  });
});
