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
  const NEUTRAL_REGEX = 'Значение не подходит (regex)';

  test('текст замечания секрета — нейтральный, без значения', () => {
    const check = new SchemaCheck(secret());

    const res = check.run({ token: 'not-a-secret', login: 'ivan' });

    expect(res).toEqual({
      ok: false,
      error: [{ field: 'token', text: NEUTRAL_REGEX }],
    });
    expect(JSON.stringify(res)).not.toContain('not-a-secret');
  });

  test('вложенное поле с секретом: field — ключ первого уровня, текст нейтральный', () => {
    const check = new SchemaCheck(
      v.object({ owner: v.object({ token: F.secret(v.string()) }) }),
    );

    const res = check.run({ owner: { token: 4242 } });

    expect(res).toEqual({
      ok: false,
      error: [
        {
          field: 'owner',
          text: 'Значение не подходит (string, ожидается string)',
        },
      ],
    });
    expect(JSON.stringify(res)).not.toContain('4242');
  });

  test('замечание обычного поля — текст схемы, как у valibot', () => {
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
  test('текст замечания поля F.sensitive — тот же нейтральный, значения нет', () => {
    const check = new SchemaCheck(
      v.object({
        contact: v.pipe(F.sensitive(v.string()), v.regex(/^[A-Z0-9]{8}$/)),
      }),
    );

    const res = check.run({ contact: 'not-a-contact' });

    expect(res).toEqual({
      ok: false,
      error: [{ field: 'contact', text: 'Значение не подходит (regex)' }],
    });
    expect(JSON.stringify(res)).not.toContain('not-a-contact');
  });
});
