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

  test('схема секретного поля целиком — нейтральный текст, ключа поля нет', () => {
    const check = new SchemaCheck(
      v.pipe(F.secret(v.string()), v.regex(/^[A-Z0-9]{8}$/)),
    );

    expect(check.run('not-a-secret')).toEqual({
      ok: false,
      error: [{ text: NEUTRAL_REGEX }],
    });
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

  test('элемент массива с секретом — нейтральный текст', () => {
    const check = new SchemaCheck(v.object({ tokens: v.array(secretText()) }));

    const res = check.run({ tokens: ['not-a-secret'] });

    expect(res).toEqual({
      ok: false,
      error: [{ field: 'tokens', text: NEUTRAL_REGEX }],
    });
    expect(JSON.stringify(res)).not.toContain('not-a-secret');
  });

  test('пустой путь у схемы-объекта с секретом — нейтральный текст, значения нет', () => {
    const res = new SchemaCheck(secret()).run(42);

    expect(res.ok).toBe(false);
    const [issue] = res.ok ? [] : res.error;
    expect(issue).not.toHaveProperty('field');
    expect(issue?.text).toBe('Значение не подходит (object, ожидается Object)');
    expect(issue?.text).not.toContain('42');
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
  ])('секрет в схеме-варианте (%s) — нейтральный текст', (_, schema) => {
    const res = new SchemaCheck(schema).run({ kind: 'a', token: 'bad-value' });

    expect(res).toEqual({
      ok: false,
      error: [{ field: 'token', text: NEUTRAL_REGEX }],
    });
    expect(JSON.stringify(res)).not.toContain('bad-value');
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

  test('обычное поле рядом с секретом — текст схемы, секрет — нейтральный', () => {
    const res = new SchemaCheck(secret()).run({ token: 'bad', login: 1 });

    expect(res).toEqual({
      ok: false,
      error: [
        { field: 'token', text: NEUTRAL_REGEX },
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

describe('SchemaCheck — схема без меток', () => {
  test('пустой путь — текст valibot как есть, значение в тексте', () => {
    const res = new SchemaCheck(v.object({ login: v.string() })).run(42);

    expect(res).toEqual({
      ok: false,
      error: [{ text: 'Invalid type: Expected Object but received 42' }],
    });
  });
});
