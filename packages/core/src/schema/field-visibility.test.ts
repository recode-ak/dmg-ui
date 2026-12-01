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
