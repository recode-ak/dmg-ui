import { describe, expect, test } from 'bun:test';
import { F, toJsonSchema } from 'dmg-core';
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

describe('JsonSchemaView.markedPaths: метка поля, в том числе в ветке anyOf/oneOf', () => {
  test.each([
    ['под v.nullable', (entry: v.GenericSchema) => v.nullable(entry)],
    ['под v.nullish', (entry: v.GenericSchema) => v.nullish(entry)],
    [
      'под v.optional(v.nullable(...))',
      (entry: v.GenericSchema) => v.optional(v.nullable(entry)),
    ],
  ])('%s: помеченная ветка помечает поле', (_, wrap) => {
    const fields = view(v.object({ pin: wrap(F.sensitive(v.string())) }));

    expect(fields.markedPaths()).toEqual([{ path: 'pin', mark: 'sensitive' }]);
  });

  test('F.secret ставит и sensitive, и secret — путь называется один раз, секретом', () => {
    const fields = view(
      v.object({ pin: v.nullish(F.secret(v.string())), name: v.string() }),
    );

    expect(fields.markedPaths()).toEqual([{ path: 'pin', mark: 'secret' }]);
  });

  test('v.union: поле помечено, если метка есть хоть в одной ветке', () => {
    const fields = view(
      v.object({
        person: v.union([
          v.object({ name: v.string(), code: F.sensitive(v.string()) }),
          v.object({ name: v.string() }),
        ]),
      }),
    );

    expect(fields.markedPaths()).toEqual([
      { path: 'person.code', mark: 'sensitive' },
    ]);
  });

  test('v.variant (oneOf): поле помечено, если метка есть хоть в одной ветке', () => {
    const fields = view(
      v.object({
        kinded: v.variant('kind', [
          v.object({ kind: v.literal('a'), code: F.secret(v.string()) }),
          v.object({ kind: v.literal('b'), title: v.string() }),
        ]),
      }),
    );

    expect(fields.markedPaths()).toEqual([
      { path: 'kinded.code', mark: 'secret' },
    ]);
  });

  test('массив: помеченный элемент — путь с []', () => {
    const fields = view(
      v.object({
        pins: v.array(v.nullable(F.sensitive(v.string()))),
        rows: v.array(v.object({ mail: F.sensitive(v.string()) })),
      }),
    );

    expect(fields.markedPaths()).toEqual([
      { path: 'pins[]', mark: 'sensitive' },
      { path: 'rows[].mail', mark: 'sensitive' },
    ]);
  });

  test('соседние поля без метки в список не входят, порядок — как у полей', () => {
    const fields = view(
      v.object({
        title: v.string(),
        code: F.sensitive(v.string()),
        name: v.string(),
        pin: F.secret(v.string()),
      }),
    );

    expect(fields.markedPaths()).toEqual([
      { path: 'code', mark: 'sensitive' },
      { path: 'pin', mark: 'secret' },
    ]);
  });

  test('чужое значение метки и форма не по схеме — пропуск, не бросок', () => {
    const schema = {
      properties: {
        a: { type: 'string', sensitive: 'yes' },
        b: { anyOf: [{ type: 'string', sensitive: true }, 'x'] },
        c: 1,
      },
    };

    expect(new JsonSchemaView(schema).markedPaths()).toEqual([
      { path: 'b', mark: 'sensitive' },
    ]);
  });
});

describe('JsonSchemaView.secretFields: секрет в ветке anyOf/oneOf', () => {
  test('v.union: поле секрета в одной ветке — имя поля в списке', () => {
    const fields = view(
      v.object({
        pin: v.union([F.secret(v.string()), v.string()]),
        name: v.string(),
      }),
    );

    expect(fields.secretFields()).toEqual(['pin']);
  });
});

describe('JsonSchemaView.sensitiveWithExamples: пример под обёрткой anyOf/oneOf', () => {
  test('v.nullable: чувствительное поле с примером в ветке — путь назван', () => {
    const fields = view(
      v.object({
        pin: v.nullable(v.pipe(F.sensitive(v.string()), v.examples(['1234']))),
      }),
    );

    expect(fields.sensitiveWithExamples()).toEqual(['pin']);
  });

  test('v.union: метка и пример в ветке — путь назван', () => {
    const fields = view(
      v.object({
        contact: v.union([
          v.string(),
          v.pipe(F.sensitive(v.string()), v.examples(['a@b.kz'])),
        ]),
      }),
    );

    expect(fields.sensitiveWithExamples()).toEqual(['contact']);
  });
});

describe('JsonSchemaView — служебное поле (F.service) не помечено', () => {
  const service = () => v.pipe(F.service(v.string()), v.examples(['abc']));

  test('markedPaths, secretFields, sensitiveWithExamples его не называют', () => {
    const fields = view(v.object({ trace: service(), name: v.string() }));

    expect(fields.markedPaths()).toEqual([]);
    expect(fields.secretFields()).toEqual([]);
    expect(fields.sensitiveWithExamples()).toEqual([]);
  });

  test('F.service(F.sensitive(x)) — только как sensitive', () => {
    const fields = view(
      v.object({
        pin: F.service(F.sensitive(v.pipe(v.string(), v.examples(['1234'])))),
      }),
    );

    expect(fields.markedPaths()).toEqual([{ path: 'pin', mark: 'sensitive' }]);
    expect(fields.secretFields()).toEqual([]);
    expect(fields.sensitiveWithExamples()).toEqual(['pin']);
  });
});
