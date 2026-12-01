import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { JsonSchemaView } from './json-schema-view';

const view = (schema: v.GenericSchema) =>
  new JsonSchemaView(toJsonSchema(schema) as Record<string, unknown>);

describe('JsonSchemaView.commonFields: поля, которые есть у любого значения схемы', () => {
  test('объект — его поля первого уровня', () => {
    const fields = view(v.object({ userId: v.string(), courseId: v.string() }));

    expect(fields.commonFields()).toEqual(['userId', 'courseId']);
  });

  test('вариант — поля, общие для всех веток', () => {
    const fields = view(
      v.variant('kind', [
        v.object({
          kind: v.literal('course'),
          userId: v.string(),
          courseId: v.string(),
        }),
        v.object({
          kind: v.literal('module'),
          userId: v.string(),
          moduleId: v.string(),
        }),
      ]),
    );

    expect(fields.commonFields()).toEqual(['kind', 'userId']);
  });
});

describe('JsonSchemaView.unsupportedFields: поля без ввода человека', () => {
  test.each([
    ['массив picklist', v.array(v.picklist(['a', 'b']))],
    ['массив строк', v.array(v.string())],
    [
      'массив picklist с пределами',
      v.pipe(v.array(v.picklist(['a'])), v.minLength(1)),
    ],
    ['необязательный массив строк', v.optional(v.array(v.string()))],
  ])('%s — множественный выбор, допустим', (_, entry) => {
    expect(view(v.object({ f: entry })).unsupportedFields()).toEqual([]);
  });

  test.each([
    ['массив объектов', v.array(v.object({ a: v.string() }))],
    ['массив чисел', v.array(v.number())],
    ['массив булевых', v.array(v.boolean())],
    ['массив массивов строк', v.array(v.array(v.string()))],
    ['массив неопределённых элементов', v.array(v.unknown())],
  ])('%s — нарушение, вид array', (_, entry) => {
    expect(view(v.object({ f: entry })).unsupportedFields()).toEqual([
      { name: 'f', kind: 'array' },
    ]);
  });

  test('объект — нарушение, вид object', () => {
    const fields = view(v.object({ f: v.object({ a: v.string() }) }));

    expect(fields.unsupportedFields()).toEqual([{ name: 'f', kind: 'object' }]);
  });

  test('массив без items (чужая схема) — нарушение', () => {
    const fields = new JsonSchemaView({
      properties: { f: { type: 'array' } },
    });

    expect(fields.unsupportedFields()).toEqual([{ name: 'f', kind: 'array' }]);
  });

  test('items со строкой, но не типа string — нарушение', () => {
    const fields = new JsonSchemaView({
      properties: { f: { type: 'array', items: { type: 'integer' } } },
    });

    expect(fields.unsupportedFields()).toEqual([{ name: 'f', kind: 'array' }]);
  });

  test('поля по порядку; допустимые между нарушениями пропускаются', () => {
    const fields = view(
      v.object({
        rows: v.array(v.object({ a: v.string() })),
        title: v.string(),
        days: v.array(v.picklist(['a'])),
        filter: v.object({}),
      }),
    );

    expect(fields.unsupportedFields()).toEqual([
      { name: 'rows', kind: 'array' },
      { name: 'filter', kind: 'object' },
    ]);
  });

  test('чужие формы не бросают и не дают нарушений', () => {
    for (const schema of [
      {},
      { properties: 'x' },
      { properties: { a: 1, b: null, c: [] } },
      { anyOf: [{ type: 'array' }] },
    ]) {
      expect(new JsonSchemaView(schema).unsupportedFields()).toEqual([]);
    }
  });
});

describe('JsonSchemaView.requiredFields: обязательные поля объекта', () => {
  test('поля без обёртки необязательности — в required; optional и nullish — нет', () => {
    const fields = view(
      v.object({
        plain: v.string(),
        opt: v.optional(v.string()),
        empty: v.nullish(v.string()),
      }),
    );

    expect(fields.requiredFields()).toEqual(['plain']);
  });

  test('чужая схема без required — пусто', () => {
    expect(new JsonSchemaView({ properties: {} }).requiredFields()).toEqual([]);
  });
});
