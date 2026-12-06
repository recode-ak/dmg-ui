import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { FieldDescription } from './field-description';
import { FIELD_LAYOUT_KEY, fieldLayout } from './field-layout';

// Раскладка варианта «ряд»: совет каналу в метаданных схемы, рядом со смыслом
// поля (`F.meaning`). Правила графа нет; читается только у вида `choice`.

const shape = (entry: v.GenericSchema) =>
  new FieldDescription('f', entry).describe();

describe('fieldLayout — метка раскладки', () => {
  test('ключ метаданных — layout, значение единственное — row', () => {
    expect(FIELD_LAYOUT_KEY).toBe('layout');
    expect(
      v.getMetadata(v.pipe(v.picklist(['a', 'b']), fieldLayout('row'))),
    ).toEqual({ [FIELD_LAYOUT_KEY]: 'row' });
  });
});

describe('FieldDescription — layout', () => {
  test('у вида choice раскладка читается в FieldShape.layout', () => {
    const entry = v.pipe(v.picklist(['a', 'b']), fieldLayout('row'));

    expect(shape(entry).layout).toBe('row');
  });

  test('раскладка читается и на самом необязательном поле, и на обёрнутой схеме', () => {
    const outer = v.pipe(
      v.optional(v.picklist(['a', 'b'])),
      fieldLayout('row'),
    );
    const inner = v.optional(
      v.pipe(v.picklist(['a', 'b']), fieldLayout('row')),
    );

    expect(shape(outer).layout).toBe('row');
    expect(shape(inner).layout).toBe('row');
  });

  test('без метки — ключа layout нет', () => {
    expect(shape(v.picklist(['a', 'b']))).not.toHaveProperty('layout');
  });

  test.each([
    ['string', v.pipe(v.string(), fieldLayout('row'))],
    ['number', v.pipe(v.number(), fieldLayout('row'))],
    ['boolean', v.pipe(v.boolean(), fieldLayout('row'))],
    ['choices', v.pipe(v.array(v.picklist(['a'])), fieldLayout('row'))],
  ])('у вида %s метка игнорируется — ключа layout нет', (_, entry) => {
    expect(shape(entry)).not.toHaveProperty('layout');
  });
});
