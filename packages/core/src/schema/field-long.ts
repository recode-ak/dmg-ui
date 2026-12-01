import * as v from 'valibot';

/** Ключ признака длинного текста в метаданных схемы поля. */
export const FIELD_LONG_KEY = 'long';

/**
 * Признак длинного текста в pipe его схемы, рядом с `v.title` и `fieldHint`:
 * канал показывает ввод поля счётчиком длины или многострочным полем. Это
 * совет каналу, а не требование: у вида не `string` метка игнорируется,
 * правила графа нет — показ решает канал.
 */
export function fieldLong(): v.GenericMetadata {
  return v.metadata({ [FIELD_LONG_KEY]: true });
}
