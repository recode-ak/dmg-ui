import * as v from 'valibot';

/** Ключ признака текста с оформлением в метаданных схемы поля. */
export const FIELD_MARKED_KEY = 'marked';

/**
 * Признак текста с оформлением в pipe его схемы, рядом со смыслом поля
 * (`F.meaning`): значение — строка с лёгким markdown (`dmg-ui/text`), канал
 * переводит в неё своё оформление и показывает прежний текст для правки. Это
 * совет каналу, а не требование: у вида не `string` и у секрета метка
 * игнорируется, правила графа нет.
 */
export function fieldMarked(): v.GenericMetadata {
  return v.metadata({ [FIELD_MARKED_KEY]: true });
}
