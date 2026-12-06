import * as v from 'valibot';

/** Ключ раскладки поля в метаданных схемы; он же ключ в JSON Schema графа. */
export const FIELD_LAYOUT_KEY = 'layout';

/** Раскладка поля в канале: единственное значение — варианты в ряд. */
export type FieldLayout = 'row';

/**
 * Раскладка поля в pipe его схемы, рядом со смыслом поля (`F.meaning`). Это совет
 * каналу, а не требование: у вида не `choice` метка игнорируется, правила
 * графа нет — расположение вариантов решает канал.
 */
export function fieldLayout(layout: FieldLayout): v.GenericMetadata {
  return v.metadata({ [FIELD_LAYOUT_KEY]: layout });
}
