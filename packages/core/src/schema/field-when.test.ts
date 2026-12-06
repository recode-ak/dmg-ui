import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import type { FieldCondition } from './field-condition.types';
import { FieldDescription } from './field-description';
import { FIELD_WHEN_KEY, fieldWhen } from './field-when';

// Условие видимости поля: метка в pipe схемы рядом со смыслом поля (`F.meaning`), чтение — через
// `FieldDescription`. Вычисляет условие `FieldConditions`, здесь — только метка.

const shape = (entry: v.GenericSchema) =>
  new FieldDescription('f', entry).describe();

const IN: FieldCondition = { field: 'kind', in: ['org'] };

describe('fieldWhen — метка условия', () => {
  test('ключ метаданных — when, он же ключ в JSON Schema графа', () => {
    expect(FIELD_WHEN_KEY).toBe('when');
  });

  test('условие лежит в метаданных схемы под ключом FIELD_WHEN_KEY', () => {
    const entry = v.pipe(v.string(), fieldWhen(IN));

    expect(v.getMetadata(entry)).toEqual({ [FIELD_WHEN_KEY]: IN });
  });

  test.each<[string, FieldCondition]>([
    ['in', { field: 'kind', in: ['org', 1, true] }],
    ['filled', { field: 'kind', filled: true }],
    ['all', { all: [IN, { field: 'a', filled: true }] }],
    ['any', { any: [IN, { field: 'a', filled: true }] }],
    ['not', { not: IN }],
    [
      'вложенное',
      { all: [{ not: { any: [IN] } }, { field: 'a', filled: true }] },
    ],
  ])('допустимая форма %s — метка собирается', (_, condition) => {
    expect(() => fieldWhen(condition)).not.toThrow();
  });

  test.each<[string, unknown]>([
    ['пустой all', { all: [] }],
    ['пустой any', { any: [] }],
    ['пустой in', { field: 'kind', in: [] }],
    ['пустое имя поля в in', { field: '', in: ['org'] }],
    ['пустое имя поля в filled', { field: '', filled: true }],
    ['пустой any внутри not', { not: { any: [] } }],
    ['пустой in внутри all', { all: [{ field: 'kind', in: [] }] }],
    ['неизвестная форма', { unknown: 1 }],
    ['поле без in и filled', { field: 'kind' }],
    ['filled не true', { field: 'kind', filled: false }],
    ['не объект', 'kind'],
  ])('%s — бросок Error, как у F.meaning', (_, condition) => {
    expect(() => fieldWhen(condition as FieldCondition)).toThrow(Error);
  });
});

describe('FieldDescription — when', () => {
  test('условие поля читается в FieldShape.when', () => {
    expect(shape(v.pipe(v.string(), fieldWhen(IN))).when).toEqual(IN);
  });

  test('условие читается и на самом необязательном поле, и на обёрнутой схеме', () => {
    const outer = v.pipe(v.optional(v.string()), fieldWhen(IN));
    const inner = v.optional(v.pipe(v.string(), fieldWhen(IN)));

    expect(shape(outer).when).toEqual(IN);
    expect(shape(inner).when).toEqual(IN);
  });

  test('поле без условия — ключа when нет', () => {
    expect(shape(v.string())).not.toHaveProperty('when');
  });

  test('по умолчанию условное поле требуется, пока видимо: whenOptional нет', () => {
    expect(
      shape(v.optional(v.pipe(v.string(), fieldWhen(IN)))),
    ).not.toHaveProperty('whenOptional');
  });

  test('{ optional: true } — ключ whenOptional в описании поля', () => {
    expect(
      shape(v.optional(v.pipe(v.string(), fieldWhen(IN, { optional: true })))),
    ).toMatchObject({ when: IN, whenOptional: true });
  });

  test('{ optional: true } кладёт whenOptional рядом с условием', () => {
    const entry = v.pipe(v.string(), fieldWhen(IN, { optional: true }));

    expect(v.getMetadata(entry)).toEqual({
      [FIELD_WHEN_KEY]: IN,
      whenOptional: true,
    });
  });

  test.each<[string, unknown]>([
    ['неизвестная форма', { bogus: true }],
    ['не объект', 'kind'],
    ['пустой in', { field: 'kind', in: [] }],
  ])(
    'неразбираемое значение метаданных (%s) — ключа when нет, без броска',
    (_, when) => {
      const entry = v.pipe(v.string(), v.metadata({ [FIELD_WHEN_KEY]: when }));

      expect(() => shape(entry)).not.toThrow();
      expect(shape(entry)).not.toHaveProperty('when');
    },
  );
});
