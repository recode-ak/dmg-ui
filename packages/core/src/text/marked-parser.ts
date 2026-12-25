import { mergeFragments } from './marked-fragments';
import { parseInline } from './marked-inline';
import { HEADING_LINE, QUOTE_LINE } from './marked-line.const';
import type { MarkedFragment } from './marked-text.types';

/** Открывающая строка блока кода: три кавычки и язык. */
const FENCE_OPEN = /^[ \t]*```[^`]*$/;
const FENCE = '```';

/**
 * Где закрывается блок, открытый на строке `i`: ближайшая ниже строка,
 * кончающаяся тройными кавычками. Один проход с конца — разбор линейный.
 */
const fenceEnds = (lines: readonly string[]): (number | undefined)[] => {
  const ends: (number | undefined)[] = [];
  let closer: number | undefined;
  for (let i = lines.length - 1; i >= 0; i--) {
    ends[i] = closer;
    if (lines[i]?.trimEnd().endsWith(FENCE)) closer = i;
  }
  return ends;
};

/** Код блока: строки между кавычками и слова перед закрывающими. */
const fenced = (
  lines: readonly string[],
  open: number,
  close: number,
): string => {
  const body = lines.slice(open + 1, close);
  const tail = (lines[close] ?? '').trimEnd().slice(0, -FENCE.length);
  if (tail.trim() !== '') body.push(tail.trimEnd());
  return body.join('\n');
};

/** Фрагменты строки: цитата, заголовок жирным или обычная. */
const parseLine = (line: string, quote?: string): MarkedFragment[] => {
  if (quote !== undefined) {
    return parseInline(line.slice(quote.length), ['quote']);
  }
  const heading = HEADING_LINE.exec(line)?.[0];
  return heading === undefined
    ? parseInline(line, [])
    : parseInline(line.slice(heading.length), ['bold']);
};

/** Строка с лёгким markdown → фрагменты; перевод строки — `\n` в тексте. */
export const parseMarked = (source: string): MarkedFragment[] => {
  const lines = source.split('\n');
  const ends = fenceEnds(lines);
  const out: MarkedFragment[] = [];
  let quoted = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const quote = QUOTE_LINE.exec(line)?.[0];
    if (i > 0) {
      // Соседние строки цитаты — одна цитата вместе с переводом между ними.
      out.push({
        text: '\n',
        styles: quoted && quote !== undefined ? ['quote'] : [],
      });
    }
    quoted = quote !== undefined;
    const end = FENCE_OPEN.test(line) ? ends[i] : undefined;
    if (end === undefined) {
      for (const fragment of parseLine(line, quote)) out.push(fragment);
      continue;
    }
    out.push({ text: fenced(lines, i, end), styles: ['codeBlock'] });
    i = end;
  }
  return mergeFragments(out);
};
