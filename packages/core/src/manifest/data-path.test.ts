import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { DataPath } from './data-path';

// Путь через точку по данным экрана: значение поля, адрес ссылки (непустая
// строка) и строгий обход для строк действия строки.

const DATA = {
  title: 'Группа',
  group: { invite: 'example.org/join/zq', empty: '', none: null },
  items: [{ id: 'a' }],
};

describe('DataPath.value — значение по пути', () => {
  test.each([
    ['поле верхнего уровня', 'title', 'Группа'],
    ['вложенное поле', 'group.invite', 'example.org/join/zq'],
    ['элемент массива по номеру', 'items.0.id', 'a'],
    ['значение null — как есть', 'group.none', null],
  ] as const)('%s', (_, path, expected) => {
    expect(DataPath.value(DATA, path)).toEqual(expected);
  });

  test.each([
    ['нет поля', 'missing'],
    ['нет родителя', 'missing.at'],
    ['родитель null', 'group.none.at'],
    ['родитель — строка', 'title.length.x'],
  ] as const)('%s — undefined', (_, path) => {
    expect(DataPath.value(DATA, path)).toBeUndefined();
  });

  test('данные не объект — undefined', () => {
    expect(DataPath.value(undefined, 'a')).toBeUndefined();
    expect(DataPath.value(null, 'a')).toBeUndefined();
    expect(DataPath.value('строка', 'a')).toBeUndefined();
  });
});

describe('DataPath.filled — адрес ссылки', () => {
  test('непустая строка по пути — адрес как есть', () => {
    expect(DataPath.filled(DATA, 'group.invite')).toBe('example.org/join/zq');
  });

  test.each([
    ['нет поля', 'group.missing'],
    ['пустая строка', 'group.empty'],
    ['null', 'group.none'],
    ['не строка', 'items'],
    ['нет родителя', 'other.at'],
  ] as const)('%s — undefined', (_, path) => {
    expect(DataPath.filled(DATA, path)).toBeUndefined();
  });
});

describe('DataPath.strict — родитель не объект — бросок', () => {
  const defect = () => new Error('данные не той формы');

  test('путь найден — значение; родителя нет — undefined', () => {
    expect(DataPath.strict(DATA, 'items', defect)).toBe(DATA.items);
    expect(DataPath.strict({}, 'group.items', defect)).toBeUndefined();
  });

  test.each([
    ['родитель null', { group: null }],
    ['родитель — строка', { group: 'строка' }],
  ] as const)('%s — бросок переданной ошибки', (_, data) => {
    expect(() => DataPath.strict(data, 'group.items', defect)).toThrow(
      'данные не той формы',
    );
  });
});

describe('DataPath.malformed — путь пустой или с пустым шагом', () => {
  test.each(['', 'a..b', '.a', 'a.', '.'])('«%s» — да', (path) => {
    expect(DataPath.malformed(path)).toBe(true);
  });

  test.each(['a', 'a.b', 'items.0.id'])('«%s» — нет', (path) => {
    expect(DataPath.malformed(path)).toBe(false);
  });
});

describe('DataPath.schema — узел JSON Schema по пути', () => {
  const described = <S extends v.GenericSchema>(schema: S) =>
    v.pipe(schema, v.description('Поле'));
  const SCHEMA = toJsonSchema(
    v.object({
      title: described(v.string()),
      group: v.optional(
        v.object({
          invite: described(v.nullable(v.string())),
          rows: v.array(v.object({ id: described(v.string()) })),
        }),
      ),
    }),
  );

  test('поле верхнего уровня — его узел', () => {
    expect(DataPath.schema(SCHEMA, 'title')).toEqual({
      type: 'string',
      description: 'Поле',
    });
  });

  test('вложенное поле через необязательного родителя — его узел', () => {
    expect(DataPath.schema(SCHEMA, 'group.invite')).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
      description: 'Поле',
    });
  });

  test.each([
    ['нет поля', 'missing'],
    ['нет поля у родителя', 'group.missing'],
    ['родитель — строка', 'title.length'],
    ['шаг через массив — items не обходятся', 'group.rows.0'],
  ] as const)('%s — undefined', (_, path) => {
    expect(DataPath.schema(SCHEMA, path)).toBeUndefined();
  });

  test('ключ прототипа — не поле: __proto__ — undefined', () => {
    expect(DataPath.schema(SCHEMA, '__proto__')).toBeUndefined();
    expect(DataPath.schema(SCHEMA, 'constructor')).toBeUndefined();
  });

  test('схема не объект — undefined', () => {
    expect(DataPath.schema(undefined, 'a')).toBeUndefined();
    expect(DataPath.schema(null, 'a')).toBeUndefined();
    expect(DataPath.schema([], 'a')).toBeUndefined();
  });
});

describe('DataPath.schema — родитель nullable/nullish (опция nullable)', () => {
  const described = <S extends v.GenericSchema>(schema: S) =>
    v.pipe(schema, v.description('Поле'));
  const INNER = v.object({ u: described(v.string()) });
  const SCHEMA = toJsonSchema(
    v.object({
      nullish: v.nullish(INNER),
      nullable: described(v.nullable(INNER)),
      deep: v.nullable(v.object({ g: v.nullish(INNER) })),
      either: v.nullable(
        v.union([INNER, v.object({ w: described(v.string()) })]),
      ),
    }),
  );
  const FIELD = { type: 'string', description: 'Поле' };

  test.each([
    ['nullish-родитель', 'nullish.u'],
    ['nullable-родитель с описанием', 'nullable.u'],
    ['два nullable-родителя подряд', 'deep.g.u'],
  ] as const)('%s — шаг внутрь объектной ветки', (_, path) => {
    expect(DataPath.schema(SCHEMA, path, { nullable: true })).toEqual(FIELD);
  });

  test('без опции nullable-родитель не обходится (UI-38: строгий путь)', () => {
    expect(DataPath.schema(SCHEMA, 'nullish.u')).toBeUndefined();
  });

  test('anyOf не из одного объекта и null — не обходится', () => {
    expect(
      DataPath.schema(SCHEMA, 'either.u', { nullable: true }),
    ).toBeUndefined();
  });

  test('конечный узел не разворачивается — anyOf как есть', () => {
    expect(
      DataPath.schema(SCHEMA, 'nullish', { nullable: true }),
    ).toMatchObject({ anyOf: [{ type: 'object' }, { type: 'null' }] });
  });
});

describe('DataPath.branches — узлы по пути через ветви anyOf/oneOf', () => {
  const described = <S extends v.GenericSchema>(schema: S) =>
    v.pipe(schema, v.description('Поле'));
  const A = v.object({ kind: v.literal('a'), u: described(v.string()) });
  const B = v.object({ kind: v.literal('b'), u: described(v.number()) });
  const C = v.object({ kind: v.literal('c') });
  const SCHEMA = toJsonSchema(
    v.object({
      plain: v.object({ u: described(v.string()) }),
      variant: v.variant('kind', [A, C]),
      mixed: v.variant('kind', [A, B, C]),
      nullable: v.nullable(v.variant('kind', [A, C])),
      union: v.optional(v.union([A, C])),
      leaf: described(v.nullable(v.string())),
    }),
  );
  const STRING = { type: 'string', description: 'Поле' };

  test.each([
    ['без ветвей — один узел', 'plain.u', [STRING]],
    ['v.variant — узел ветви с полем', 'variant.u', [STRING]],
    ['v.variant в nullable — null-ветвь пропущена', 'nullable.u', [STRING]],
    ['v.union объектов', 'union.u', [STRING]],
    [
      'поле в двух ветвях — оба узла по порядку',
      'mixed.u',
      [STRING, { type: 'number', description: 'Поле' }],
    ],
    ['поля нет ни в одной ветви — пусто', 'variant.missing', []],
    ['ключ прототипа — не поле', 'variant.__proto__', []],
  ] as const)('%s', (_, path, nodes) => {
    expect(DataPath.branches(SCHEMA, path)).toEqual(nodes);
  });

  test('конечный узел не разворачивается — anyOf как есть', () => {
    expect(DataPath.branches(SCHEMA, 'leaf')).toEqual([
      {
        anyOf: [{ type: 'string' }, { type: 'null' }],
        description: 'Поле',
      },
    ]);
  });

  test('схема не объект — пусто', () => {
    expect(DataPath.branches(null, 'a')).toEqual([]);
  });
});

describe('DataPath.put — запись по пути в копию', () => {
  test('поле на пути — заменено; поля нет, родитель объект — поставлено; исходное не тронуто', () => {
    const data = { a: { b: 1, c: 2 }, d: 3 };

    expect(DataPath.put(data, 'a.b', 9)).toEqual({ a: { b: 9, c: 2 }, d: 3 });
    expect(DataPath.put(data, 'a.x', 9)).toEqual({
      a: { b: 1, c: 2, x: 9 },
      d: 3,
    });
    expect(DataPath.put(data, 'e', 9)).toEqual({ ...data, e: 9 });
    expect(DataPath.put({ a: { b: { c: 1 } } }, 'a.b.c', 9)).toEqual({
      a: { b: { c: 9 } },
    });
    expect(data).toEqual({ a: { b: 1, c: 2 }, d: 3 });
  });

  test('родителя нет или он не объект (null, массив, строка) — undefined', () => {
    expect(DataPath.put({}, 'a.b', 9)).toBeUndefined();
    expect(DataPath.put({ a: null }, 'a.b', 9)).toBeUndefined();
    expect(DataPath.put({ a: [] }, 'a.b', 9)).toBeUndefined();
    expect(DataPath.put({ a: 'x' }, 'a.b', 9)).toBeUndefined();
    expect(DataPath.put(undefined, 'a', 9)).toBeUndefined();
  });

  test('ключ прототипа — не поле: запись — собственное поле копии', () => {
    const put = DataPath.put({}, '__proto__', { polluted: true }) as object;

    expect(Object.hasOwn(put, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(put)).toBe(Object.prototype);
    expect(DataPath.put({}, '__proto__.polluted', true)).toBeUndefined();
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
