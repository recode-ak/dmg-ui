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

  test('схема не объект — undefined', () => {
    expect(DataPath.schema(undefined, 'a')).toBeUndefined();
    expect(DataPath.schema(null, 'a')).toBeUndefined();
    expect(DataPath.schema([], 'a')).toBeUndefined();
  });
});
