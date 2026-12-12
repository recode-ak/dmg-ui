/** Подстрока описания отказа «правка не меняет сообщение» — в нижнем регистре. */
export const NOT_MODIFIED = 'message is not modified';

/**
 * Подстрока описания отказа «имя темы то же» (D-UI-140), в нижнем регистре:
 * повтор переименования идемпотентен, как «message is not modified». Дословно
 * в Bot API не подтверждена — неизвестное описание даёт обычный отказ.
 */
export const TOPIC_NOT_MODIFIED = 'topic_not_modified';

/**
 * Подстроки описаний отказа «темы нет» (D-UI-140), в нижнем регистре:
 * удаление уже удалённой темы идемпотентно. Дословно не подтверждены.
 */
export const TOPIC_NOT_FOUND = [
  'thread not found',
  'topic_id_invalid',
] as const;

/**
 * Подстрока описания отказа «сообщения нет» на удалении (D-UI-165), в нижнем
 * регистре: служебную строку уже удалил админ или апдейт пришёл повтором.
 */
export const MESSAGE_NOT_FOUND = 'message to delete not found';
