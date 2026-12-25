import { parseMarked } from './marked-parser';
import type { MarkedFragment } from './marked-text.types';
import { writeMarked } from './marked-writer';

/**
 * Строка с лёгким markdown (D-UI-230). Ни один метод не бросает ни на какой
 * строке: чего разбор не понял, то остаётся словами.
 */
export const MarkedText = {
  /** Фрагменты разбора; их тексты подряд — видимый текст. */
  parse(source: string): readonly MarkedFragment[] {
    return parseMarked(source);
  },

  /** Обратно в строку. */
  write(fragments: readonly MarkedFragment[]): string {
    return writeMarked(fragments);
  },

  /**
   * Простая строка → строка, которая показывается ровно так же — и отдельно,
   * и вставкой внутрь знаков или подписи ссылки. Что окажется вокруг,
   * неизвестно, поэтому знаки экранируются всегда, а не по соседям, как в
   * `write`.
   */
  escape(plain: string): string {
    return plain.replace(/[\\*~`[\]]/g, '\\$&').replace(/^[>#]/gm, '\\$&');
  },

  /** Видимые слова без знаков разметки. */
  words(source: string): string {
    return parseMarked(source)
      .map((fragment) => fragment.text)
      .join('');
  },
} as const;
