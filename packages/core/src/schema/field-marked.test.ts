import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { FieldDescription } from './field-description';
import { FieldInput } from './field-input';
import { FIELD_MARKED_KEY, fieldMarked } from './field-marked';

// Признак текста с оформлением: совет каналу в метаданных схемы, по образцу
// `fieldLong`. Читается только у вида `string` без секрета.

const shape = (entry: v.GenericSchema) =>
  new FieldDescription('f', entry).describe();

describe('fieldMarked — метка текста с оформлением', () => {
  test('ключ метаданных — marked, значение true', () => {
    expect(FIELD_MARKED_KEY).toBe('marked');
    expect(v.getMetadata(v.pipe(v.string(), fieldMarked()))).toEqual({
      [FIELD_MARKED_KEY]: true,
    });
  });
});

describe('FieldDescription — marked', () => {
  test('у вида string признак читается в FieldShape.marked', () => {
    expect(shape(v.pipe(v.string(), fieldMarked())).marked).toBe(true);
  });

  test('признак читается и на необязательном поле, и под обёртками', () => {
    const outer = v.pipe(v.optional(v.string()), fieldMarked());
    const inner = v.nullish(v.pipe(v.string(), fieldMarked()));

    expect(shape(outer).marked).toBe(true);
    expect(shape(inner).marked).toBe(true);
  });

  test('признак живёт рядом с пределами длины: maxLength остаётся', () => {
    const entry = v.pipe(v.string(), v.maxLength(500), fieldMarked());

    expect(shape(entry)).toMatchObject({
      kind: 'string',
      limits: { maxLength: 500 },
      marked: true,
    });
  });

  test('без метки — ключа marked нет', () => {
    expect(shape(v.string())).not.toHaveProperty('marked');
  });

  test.each([
    ['number', v.pipe(v.number(), fieldMarked())],
    ['boolean', v.pipe(v.boolean(), fieldMarked())],
    ['choice', v.pipe(v.picklist(['a', 'b']), fieldMarked())],
    ['choices', v.pipe(v.array(v.picklist(['a'])), fieldMarked())],
    ['date', v.pipe(v.string(), v.isoDate(), fieldMarked())],
    ['секрет', v.pipe(F.secret(v.string()), fieldMarked())],
    [
      'секрет под обёрткой',
      v.optional(F.secret(v.pipe(v.string(), fieldMarked()))),
    ],
  ])('у вида %s метка игнорируется — ключа marked нет', (_, entry) => {
    expect(shape(entry)).not.toHaveProperty('marked');
  });
});

describe('FieldInput.limitsText — поле с меткой', () => {
  test('предел длины — вместе с оформлением', () => {
    const input = new FieldInput({
      kind: 'string',
      limits: { minLength: 1, maxLength: 100 },
      marked: true,
    });

    expect(input.limitsText()).toBe(
      'от 1 до 100 символов вместе с оформлением',
    );
  });

  test('только нижний предел — без оговорки', () => {
    const input = new FieldInput({
      kind: 'string',
      limits: { minLength: 3 },
      marked: true,
    });

    expect(input.limitsText()).toBe('не короче 3 символов');
  });

  test('без предела — строки пределов нет', () => {
    expect(new FieldInput({ kind: 'string', marked: true }).limitsText()).toBe(
      undefined,
    );
  });
});
