import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { FieldDescription } from './field-description';
import { FIELD_LONG_KEY, fieldLong } from './field-long';

// Признак длинного текста (D-UI-135): совет каналу в метаданных
// схемы, по образцу `fieldLayout`. Правила графа нет; читается только у вида
// `string`.

const shape = (entry: v.GenericSchema) =>
  new FieldDescription('f', entry).describe();

describe('fieldLong — метка длинного текста', () => {
  test('ключ метаданных — long, значение true', () => {
    expect(FIELD_LONG_KEY).toBe('long');
    expect(v.getMetadata(v.pipe(v.string(), fieldLong()))).toEqual({
      [FIELD_LONG_KEY]: true,
    });
  });
});

describe('FieldDescription — long', () => {
  test('у вида string признак читается в FieldShape.long', () => {
    expect(shape(v.pipe(v.string(), fieldLong())).long).toBe(true);
  });

  test('признак читается и на необязательном поле, и на обёрнутой схеме', () => {
    const outer = v.pipe(v.optional(v.string()), fieldLong());
    const inner = v.optional(v.pipe(v.string(), fieldLong()));

    expect(shape(outer).long).toBe(true);
    expect(shape(inner).long).toBe(true);
  });

  test('признак живёт рядом с пределами длины: maxLength остаётся', () => {
    const entry = v.pipe(v.string(), v.maxLength(500), fieldLong());

    expect(shape(entry)).toMatchObject({
      kind: 'string',
      limits: { maxLength: 500 },
      long: true,
    });
  });

  test('без метки — ключа long нет', () => {
    expect(shape(v.string())).not.toHaveProperty('long');
  });

  test.each([
    ['number', v.pipe(v.number(), fieldLong())],
    ['boolean', v.pipe(v.boolean(), fieldLong())],
    ['choice', v.pipe(v.picklist(['a', 'b']), fieldLong())],
    ['choices', v.pipe(v.array(v.picklist(['a'])), fieldLong())],
    ['date', v.pipe(v.string(), v.isoDate(), fieldLong())],
  ])('у вида %s метка игнорируется — ключа long нет', (_, entry) => {
    expect(shape(entry)).not.toHaveProperty('long');
  });
});
