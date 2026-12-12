import type { FormattedText, TextFragment } from './message.types';

/**
 * Хвост текста абзацем: пустая строка в конец простого фрагмента (как у
 * `TextBuilder`), иначе отдельным фрагментом; затем хвост. Общий шаг
 * нумерованных строк вида и запаса ссылок текстом (`LinkText`).
 */
export const TextTail = {
  paragraph(text: FormattedText, tail: readonly TextFragment[]): FormattedText {
    const paragraph = '\n\n';
    const last = text.at(-1);
    if (last === undefined) return tail;
    if (
      last.styles.length === 0 &&
      last.link === undefined &&
      last.moment === undefined
    ) {
      return [
        ...text.slice(0, -1),
        { ...last, text: last.text + paragraph },
        ...tail,
      ];
    }
    return [...text, { text: paragraph, styles: [] }, ...tail];
  },
} as const;
