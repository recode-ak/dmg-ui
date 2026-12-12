import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { FieldDescription } from './field-description';
import { FIELD_SKIP_KEY, FIELD_SKIP_MAX, fieldSkip } from './field-skip';

// Подпись пропуска необязательного поля (D-UI-164): совет каналу в
// метаданных схемы, по образцу `fieldLong`. Читается только у необязательного
// поля — у обязательного пропуска нет.

const shape = (entry: v.GenericSchema) =>
  new FieldDescription('f', entry).describe();

describe('fieldSkip — метка подписи пропуска', () => {
  test('ключ метаданных — skip, значение — подпись', () => {
    expect(FIELD_SKIP_KEY).toBe('skip');
    expect(v.getMetadata(v.pipe(v.string(), fieldSkip('Без слова')))).toEqual({
      [FIELD_SKIP_KEY]: 'Без слова',
    });
  });

  test.each([
    ['пустая', ''],
    ['из пробелов', '   '],
  ])('%s подпись — бросок при объявлении', (_name, label) => {
    expect(() => fieldSkip(label)).toThrow('fieldSkip: подпись пропуска пуста');
  });
});

test('подпись длиннее предела — бросок; ровно предел — можно', () => {
  expect(FIELD_SKIP_MAX).toBe(32);
  expect(() => fieldSkip('я'.repeat(FIELD_SKIP_MAX))).not.toThrow();
  expect(() => fieldSkip('я'.repeat(FIELD_SKIP_MAX + 1))).toThrow(
    'fieldSkip: подпись пропуска длиннее 32 знаков',
  );
});

describe('FieldDescription — skip', () => {
  test('у необязательного поля подпись читается в FieldShape.skip — снаружи и внутри обёртки', () => {
    const outer = v.pipe(v.optional(v.string()), fieldSkip('Без слова'));
    const inner = v.optional(v.pipe(v.string(), fieldSkip('Без слова')));

    expect(shape(outer).skip).toBe('Без слова');
    expect(shape(inner).skip).toBe('Без слова');
  });

  test('внешняя метка главнее внутренней', () => {
    const entry = v.pipe(
      v.optional(v.pipe(v.string(), fieldSkip('Внутри'))),
      fieldSkip('Снаружи'),
    );

    expect(shape(entry).skip).toBe('Снаружи');
  });

  test('у обязательного поля метка не читается: пропуска нет', () => {
    expect(
      shape(v.pipe(v.string(), fieldSkip('Без слова'))),
    ).not.toHaveProperty('skip');
  });

  test('без метки ключа нет', () => {
    expect(shape(v.optional(v.string()))).not.toHaveProperty('skip');
  });
});
