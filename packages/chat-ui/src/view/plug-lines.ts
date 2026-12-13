import type { PlugShow } from 'dmg-ui';

/**
 * Строки показа вклада (`PlugShow`) для представления сервиса в беседе: у
 * вклада своих представлений нет — тексты раскладывает представление
 * сервиса, этот помощник даёт строки по умолчанию. Тексты — по порядку
 * показа (он же порядок договора места), список — строками; варианты — «подпись — что будет» (пустое «что
 * будет» — только подпись). Кнопки вариантов рисует беседа сама: варианты —
 * действия экрана.
 * @see plug-lines.test.ts
 */
export const PlugLines = {
  /** Тексты показа строками: одиночный — строкой, список — по строке. */
  texts(show: PlugShow): readonly string[] {
    return Object.values(show.texts).flatMap((text) =>
      typeof text === 'string' ? [text] : text,
    );
  },

  /** Варианты показа: «подпись — что будет». */
  variants(show: PlugShow): readonly string[] {
    return show.variants.map(({ label, effect }) =>
      effect.trim() === '' ? label : `${label} — ${effect}`,
    );
  },

  /** Тексты, затем варианты. */
  of(show: PlugShow): readonly string[] {
    return [...PlugLines.texts(show), ...PlugLines.variants(show)];
  },
} as const;
