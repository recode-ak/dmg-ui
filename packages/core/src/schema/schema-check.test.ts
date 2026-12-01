import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { SchemaCheck } from './schema-check';

describe('SchemaCheck', () => {
  test('замечание во вложенном поле — field — ключ первого уровня', () => {
    const check = new SchemaCheck(
      v.object({ owner: v.object({ name: v.string('Имя — строка') }) }),
    );

    expect(check.run({ owner: { name: 1 } })).toEqual({
      ok: false,
      error: [{ field: 'owner', text: 'Имя — строка' }],
    });
  });
});

describe('SchemaCheck — поле-секрет (F.secret)', () => {
  const secretText = () =>
    v.pipe(F.secret(v.string()), v.regex(/^[A-Z0-9]{8}$/));
  const secret = () => v.object({ token: secretText(), login: v.string() });

  test('текст замечания секрета — без значения', () => {
    const check = new SchemaCheck(secret());

    expect(check.run({ token: 'not-a-secret', login: 'ivan' })).toEqual({
      ok: false,
      error: [{ field: 'token', text: 'Значение не подходит' }],
    });
  });

  test('схема секретного поля целиком — тот же текст, ключа поля нет', () => {
    const check = new SchemaCheck(
      v.pipe(F.secret(v.string()), v.regex(/^[A-Z0-9]{8}$/)),
    );

    expect(check.run('not-a-secret')).toEqual({
      ok: false,
      error: [{ text: 'Значение не подходит' }],
    });
  });

  test('замечание без ключа у схемы-объекта с секретом — исходный текст', () => {
    const res = new SchemaCheck(secret()).run(42);

    expect(res.ok).toBe(false);
    const [issue] = res.ok ? [] : res.error;
    expect(issue).not.toHaveProperty('field');
    expect(issue?.text).toContain('42');
  });

  test.each([
    [
      'variant',
      v.variant('kind', [
        v.object({ kind: v.literal('a'), token: secretText() }),
        v.object({ kind: v.literal('b'), token: v.string() }),
      ]),
    ],
    [
      'union',
      v.union([
        v.object({ kind: v.literal('a'), token: secretText() }),
        v.object({ kind: v.literal('b'), token: v.string() }),
      ]),
    ],
  ])('секрет в схеме-варианте (%s) — маска', (_, schema) => {
    expect(
      new SchemaCheck(schema).run({ kind: 'a', token: 'bad-value' }),
    ).toEqual({
      ok: false,
      error: [{ field: 'token', text: 'Значение не подходит' }],
    });
  });

  test('замечание обычного поля — текст схемы', () => {
    const check = new SchemaCheck(secret());

    expect(check.run({ token: 'ABCDEFGH', login: 1 })).toEqual({
      ok: false,
      error: [
        {
          field: 'login',
          text: 'Invalid type: Expected string but received 1',
        },
      ],
    });
  });
});

describe('SchemaCheck — персональные данные (F.sensitive)', () => {
  test('текст замечания поля F.sensitive скрыт, как у F.secret', () => {
    const check = new SchemaCheck(
      v.object({
        contact: v.pipe(F.sensitive(v.string()), v.regex(/^[A-Z0-9]{8}$/)),
      }),
    );

    expect(check.run({ contact: 'not-a-contact' })).toEqual({
      ok: false,
      error: [{ field: 'contact', text: 'Значение не подходит' }],
    });
  });
});
