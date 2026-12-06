import * as v from 'valibot';
import type { FieldCondition } from './field-condition.types';
import { FieldConditions } from './field-conditions';
import type { FieldWhenOptions } from './field-when.types';

/** Ключ условия поля в метаданных схемы; он же ключ в JSON Schema графа. */
export const FIELD_WHEN_KEY = 'when';

/** Ключ «условие необязательно и при видимости» в тех же метаданных. */
export const FIELD_WHEN_OPTIONAL_KEY = 'whenOptional';

/**
 * Условие видимости поля в pipe его схемы, рядом со смыслом поля (`F.meaning`):
 * `v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] }))`. Ключ
 * называется только здесь: опечатка в `v.metadata({ when })` молчала бы.
 * Условие неразбираемого вида — бросок, как ошибка программиста: иначе поле
 * молча стало бы безусловным. Условие на секрет не поддерживается (UI-40).
 *
 * Поле с условием по умолчанию требуется, пока видимо, поэтому в схеме оно
 * объявляется необязательным (`v.optional`, `v.exactOptional`, `v.nullish`) —
 * требование UI-40. `{ optional: true }` снимает и это: поле необязательно и
 * при видимости.
 */
export function fieldWhen(
  condition: FieldCondition,
  options: FieldWhenOptions = {},
): v.GenericMetadata {
  if (FieldConditions.parse(condition) === undefined) {
    throw new Error(
      'Условие поля не разбирается: нужно поле и in, filled, all, any или not',
    );
  }
  return v.metadata({
    [FIELD_WHEN_KEY]: condition,
    ...(options.optional === true ? { [FIELD_WHEN_OPTIONAL_KEY]: true } : {}),
  });
}
