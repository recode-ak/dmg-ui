import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { ActionInput } from '../screen/action-input';
import { FieldVisibility } from './field-visibility';
import { fieldWhen } from './field-when';

// Единственная точка «видимые имена» (D-UI-135): её зовут и форма, и сервер.
// Один проход сверху вниз; скрытое поле — «нет значения» для условий ниже.

const chain = new ActionInput(
  v.object({
    a: v.picklist(['yes', 'no']),
    b: v.optional(v.pipe(v.string(), fieldWhen({ field: 'a', in: ['yes'] }))),
    c: v.optional(v.pipe(v.string(), fieldWhen({ field: 'b', filled: true }))),
    d: v.optional(
      v.pipe(v.string(), fieldWhen({ not: { field: 'b', filled: true } })),
    ),
  }),
);

const namesOf = (values: Record<string, unknown>) =>
  [...FieldVisibility.of(chain.fields()).names(values)].sort();

describe('FieldVisibility.names', () => {
  test('поля без условия видимы всегда, даже без значений', () => {
    const plain = new ActionInput(
      v.object({ x: v.string(), y: v.optional(v.number()) }),
    );

    expect(FieldVisibility.of(plain.fields()).names({})).toEqual(
      new Set(['x', 'y']),
    );
  });

  test('условие выполнено — поле видимо, не выполнено — скрыто', () => {
    expect(namesOf({ a: 'yes' })).toContain('b');
    expect(namesOf({ a: 'no' })).not.toContain('b');
    expect(namesOf({})).not.toContain('b');
  });

  test('цепочка: скрытое b — «нет значения» для c, даже если в значениях осталось старое b', () => {
    expect(namesOf({ a: 'no', b: 'старое' })).toEqual(['a', 'd']);
  });

  test('цепочка: видимое заполненное b открывает c и прячет d', () => {
    expect(namesOf({ a: 'yes', b: 'x' })).toEqual(['a', 'b', 'c']);
  });

  test('цепочка: видимое пустое b — c скрыто, d видимо', () => {
    expect(namesOf({ a: 'yes', b: '' })).toEqual(['a', 'b', 'd']);
  });

  test('not над скрытым полем выполнен: скрытое = нет значения', () => {
    expect(namesOf({ a: 'no' })).toContain('d');
  });

  test('значение секрета в условиях не участвует', () => {
    const guarded = new ActionInput(
      v.object({
        pin: F.secret(v.string()),
        code: v.optional(
          v.pipe(v.string(), fieldWhen({ field: 'pin', filled: true })),
        ),
      }),
    );

    expect(FieldVisibility.of(guarded.fields()).names({ pin: '1234' })).toEqual(
      new Set(['pin']),
    );
  });
});

// Заполненность своего поля считается по исходным значениям: секрет в `known`
// для условий не кладётся, но без него условно-обязательный секрет был бы
// «не заполнен» всегда (D-UI-135).
const guarded = new ActionInput(
  v.object({
    kind: v.picklist(['person', 'org']),
    org: v.optional(
      v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
    ),
    site: v.optional(
      v.pipe(
        v.string(),
        fieldWhen({ field: 'kind', in: ['org'] }, { optional: true }),
      ),
    ),
  }),
);

const missingOf = (values: Record<string, unknown>) =>
  FieldVisibility.of(guarded.fields()).missing(values);

describe('FieldVisibility.missing', () => {
  test('видимое условно-обязательное без значения — в missing', () => {
    expect(missingOf({ kind: 'org' })).toEqual(['org']);
    expect(missingOf({ kind: 'org', org: '' })).toEqual(['org']);
  });

  test('видимое заполненное поле — не в missing', () => {
    expect(missingOf({ kind: 'org', org: 'ACME' })).toEqual([]);
  });

  test('whenOptional: видимое, но необязательное — не в missing', () => {
    expect(missingOf({ kind: 'org' })).not.toContain('site');
  });

  test('скрытое поле — не в missing, даже с ключом в значениях', () => {
    expect(missingOf({ kind: 'person' })).toEqual([]);
    expect(missingOf({ kind: 'person', org: 'ACME' })).toEqual([]);
  });

  test('условный секрет: заполненный — не в missing, пустой — в missing', () => {
    const pin = new ActionInput(
      v.object({
        kind: v.picklist(['person', 'org']),
        code: F.secret(
          v.optional(
            v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
          ),
        ),
      }),
    );
    const missing = (values: Record<string, unknown>) =>
      FieldVisibility.of(pin.fields()).missing(values);

    expect(missing({ kind: 'org', code: '1234' })).toEqual([]);
    expect(missing({ kind: 'org' })).toEqual(['code']);
    expect(missing({ kind: 'org', code: '' })).toEqual(['code']);
    expect(missing({ kind: 'person' })).toEqual([]);
  });
});
