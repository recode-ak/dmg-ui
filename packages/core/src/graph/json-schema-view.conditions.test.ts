import { describe, expect, test } from 'bun:test';
import { F, toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { fieldWhen } from '../schema/field-when';
import { JsonSchemaView } from './json-schema-view';

// Условия видимости полей в JSON Schema графа: `when` лежит в `properties`
// рядом с `hint` (D-UI-135); правило UI-40 читает их через `conditions()`.

const view = (schema: v.GenericSchema) =>
  new JsonSchemaView(toJsonSchema(schema) as Record<string, unknown>);

describe('JsonSchemaView.conditions: условия видимости полей', () => {
  const IN = { field: 'kind', in: ['org'] } as const;

  test('when читается из properties по порядку полей', () => {
    const fields = view(
      v.object({
        kind: v.picklist(['person', 'org']),
        org: v.optional(v.pipe(v.string(), fieldWhen(IN))),
        note: v.optional(
          v.pipe(v.string(), fieldWhen({ field: 'org', filled: true })),
        ),
      }),
    );

    expect(fields.conditions()).toEqual([
      { field: 'org', when: IN },
      { field: 'note', when: { field: 'org', filled: true } },
    ]);
  });

  test('поля без условия в список не входят', () => {
    const fields = view(v.object({ a: v.string(), b: v.number() }));

    expect(fields.conditions()).toEqual([]);
  });

  test('вложенное условие читается целиком', () => {
    const when = { all: [IN, { not: { field: 'x', filled: true } }] } as const;
    const fields = view(
      v.object({ f: v.optional(v.pipe(v.string(), fieldWhen(when))) }),
    );

    expect(fields.conditions()).toEqual([{ field: 'f', when }]);
  });

  test('чужие формы не бросают: нет properties, не объекты, не записи', () => {
    for (const schema of [
      {},
      { properties: 'x' },
      { properties: [1] },
      { properties: { a: 1, b: null, c: [], d: 'when' } },
      { anyOf: [{ properties: { a: { when: IN } } }] },
    ]) {
      expect(() => new JsonSchemaView(schema).conditions()).not.toThrow();
      expect(new JsonSchemaView(schema).conditions()).toEqual([]);
    }
  });

  test.each([
    ['v.nullish', (entry: v.GenericSchema) => v.nullish(entry)],
    [
      'v.optional(v.nullable(...))',
      (entry: v.GenericSchema) => v.optional(v.nullable(entry)),
    ],
  ])(
    'обёртка null (%s): when читается из ветки anyOf, а не теряется',
    (_, wrap) => {
      const fields = view(
        v.object({
          kind: v.picklist(['person', 'org']),
          org: wrap(v.pipe(v.string(), fieldWhen(IN))),
        }),
      );

      expect(fields.conditions()).toEqual([{ field: 'org', when: IN }]);
    },
  );

  test('чужое значение when не бросает', () => {
    const fields = new JsonSchemaView({
      properties: { a: { type: 'string', when: 42 } },
    });

    expect(() => fields.conditions()).not.toThrow();
  });
});

describe('JsonSchemaView.secretFields: секрет под обёрткой null', () => {
  test.each([
    ['v.nullish', (entry: v.GenericSchema) => v.nullish(entry)],
    [
      'v.optional(v.nullable(...))',
      (entry: v.GenericSchema) => v.optional(v.nullable(entry)),
    ],
  ])('обёртка null (%s): secret читается из ветки anyOf', (_, wrap) => {
    const fields = view(
      v.object({
        pin: wrap(F.secret(v.string())),
        name: v.string(),
      }),
    );

    expect(fields.secretFields()).toEqual(['pin']);
  });

  test('секрет внутри массива — не имя поля первого уровня', () => {
    const fields = view(
      v.object({
        pins: v.array(F.secret(v.string())),
        pin: F.secret(v.string()),
      }),
    );

    expect(fields.secretFields()).toEqual(['pin']);
  });
});
