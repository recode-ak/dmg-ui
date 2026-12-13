import type { PlugShow } from 'dmg-ui';
import { VIEW_TEXTS } from './view.const';

/**
 * Строки показа вклада (`PlugShow`) для представления сервиса в беседе: у
 * вклада своих представлений нет — тексты раскладывает представление
 * сервиса, этот помощник даёт строки по умолчанию. Тексты — по порядку
 * показа (он же порядок договора места), список — строками; варианты —
 * «подпись — что будет» (пустое «что будет» — только подпись), отключённый —
 * с пометкой и причиной вместо «что будет»: строка не обещает недоступного.
 * Кнопки вариантов рисует беседа сама: варианты — действия экрана.
 * @see plug-lines.test.ts
 */
export const PlugLines = {
  /** Тексты показа строками: одиночный — строкой, список — по строке. */
  texts(show: PlugShow): readonly string[] {
    return Object.values(show.texts).flatMap((text) =>
      typeof text === 'string' ? [text] : text,
    );
  },

  /** Варианты показа: «подпись — что будет»; отключённый — «🚫 подпись — причина». */
  variants(show: PlugShow): readonly string[] {
    return show.variants.map(({ label, effect, disabled }) => {
      if (disabled !== undefined) {
        return `${VIEW_TEXTS.disabledMark} ${label} — ${disabled}`;
      }
      return effect.trim() === '' ? label : `${label} — ${effect}`;
    });
  },

  /** Тексты, затем варианты. */
  of(show: PlugShow): readonly string[] {
    return [...PlugLines.texts(show), ...PlugLines.variants(show)];
  },
} as const;
