import * as v from 'valibot';

/** Ключ подписи пропуска в метаданных схемы поля; он же ключ в JSON Schema графа. */
export const FIELD_SKIP_KEY = 'skip';

/** Знаков в подписи пропуска: подпись короткая — канал ставит её рядом с навигацией формы. */
export const FIELD_SKIP_MAX = 32;

/**
 * Подпись пропуска необязательного поля в pipe его схемы или в `show` правки
 * поля (`fields`): чем канал называет шаг дальше без значения, когда «След.»
 * значит решение («Без слова» вместо «След. ▶️»). Совет каналу: у
 * обязательного поля метка не читается, правила графа нет. Пустая подпись
 * и подпись длиннее `FIELD_SKIP_MAX` знаков — бросок при объявлении.
 */
export function fieldSkip(label: string): v.GenericMetadata {
  if (label.trim() === '') {
    throw new Error('fieldSkip: подпись пропуска пуста');
  }
  if ([...label].length > FIELD_SKIP_MAX) {
    throw new Error(
      `fieldSkip: подпись пропуска длиннее ${FIELD_SKIP_MAX} знаков`,
    );
  }
  return v.metadata({ [FIELD_SKIP_KEY]: label });
}
