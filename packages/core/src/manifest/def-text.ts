// Подстановки `{путь}` в Def-тексте (D-UI-175): подпись и описание выхода,
// `reply` действия уведомления, подпись заметки экрана. Путь — шаги
// `[A-Za-z0-9_]` через точку, обход — `DataPath.value`; прочие фигурные
// скобки — текст. Годность пути по схеме данных проверяет правило графа UI-44.

import { DataPath } from './data-path';

/** Подстановка: `{` путь `}`; группа — путь. */
const SLOT = /\{([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\}/g;

/**
 * Def-текст с подстановками из данных.
 * @see def-text.test.ts
 */
export const DefText = {
  /** Пути подстановок текста по порядку, без повторов; нет — пусто. */
  slots(text: string): readonly string[] {
    return [
      ...new Set(Array.from(text.matchAll(SLOT), (match) => match[1])),
    ].filter((path): path is string => path !== undefined);
  },

  /**
   * Текст с данными: строка — как есть, число — `String`; иначе (нет поля,
   * `null`, объект, логическое) — пусто. Значение не раскрывается повторно.
   */
  fill(text: string, data: unknown): string {
    return text.replace(SLOT, (_, path: string) => {
      const value = DataPath.value(data, path);
      if (typeof value === 'string') return value;
      return typeof value === 'number' ? String(value) : '';
    });
  },
} as const;
