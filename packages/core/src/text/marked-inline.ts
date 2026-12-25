import { fragmentOf } from './marked-fragments';
import { SPECIAL_SIGNS } from './marked-line.const';
import { MarkedLink } from './marked-link';
import type { MarkedFragment, TextStyle } from './marked-text.types';

type Toggle = 'bold' | 'italic' | 'strike';

/** Знаки выделения: открывают и закрывают, только когда нашлась пара. */
type Mark = {
  readonly raw: string;
  readonly styles: readonly Toggle[];
  readonly canOpen: boolean;
  readonly canClose: boolean;
  /** Стили, для которых у этих знаков есть пара. */
  readonly paired: Set<Toggle>;
  readonly link?: string;
};

type Words = {
  readonly text: string;
  readonly code: boolean;
  readonly link?: string;
};

type Token = Words | Mark;

/** `[подпись](адрес)`: подпись — без неэкранированных скобок, адрес — без пробелов и скобок без пары. */
const LINK = /\[((?:\\.|[^[\]\\])+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/y;

/** Знаки, на которых разбор строки останавливается. */
const STOP = /[\\`[*~]/g;

const isMark = (token: Token): token is Mark => 'raw' in token;

const stylesOfRun = (sign: string, length: number): readonly Toggle[] => {
  if (sign === '~') return length === 2 ? ['strike'] : [];
  if (length === 1) return ['italic'];
  if (length === 2) return ['bold'];
  return length === 3 ? ['bold', 'italic'] : [];
};

/**
 * Закрывающий ряд кавычек: ближайший после `from` той же длины. Ряды строки
 * размечаются один раз, спрашивают по возрастанию `from` — проход линейный.
 */
const codeCloser = (line: string) => {
  let runs: Map<number, { at: number[]; next: number }> | undefined;
  return (length: number, from: number): number | undefined => {
    if (runs === undefined) {
      runs = new Map();
      for (const { 0: run, index } of line.matchAll(/`+/g)) {
        const same = runs.get(run.length);
        if (same === undefined) {
          runs.set(run.length, { at: [index], next: 0 });
        } else same.at.push(index);
      }
    }
    const same = runs.get(length);
    if (same === undefined) return undefined;
    while ((same.at[same.next] ?? from) < from) same.next++;
    return same.at[same.next];
  };
};

/**
 * Строка без перевода строки → куски слов и знаки выделения; один проход.
 * `link` — адрес, когда строка — подпись ссылки: ссылка в ссылке не
 * разбирается, код — слова. Край строки и подписи для знаков — пробел.
 */
const tokenize = (line: string, out: Token[], link?: string): void => {
  const at = link === undefined ? {} : { link };
  const closer = codeCloser(line);
  const words = (text: string, code = false) => out.push({ text, code, ...at });
  let i = 0;
  while (i < line.length) {
    STOP.lastIndex = i;
    const stop = STOP.exec(line)?.index ?? line.length;
    if (stop > i) words(line.slice(i, stop));
    i = stop;
    const sign = line[i];
    if (sign === undefined) return;
    const next = line[i + 1];
    if (sign === '\\' && next !== undefined && SPECIAL_SIGNS.includes(next)) {
      words(next);
      i += 2;
      continue;
    }
    if (sign === '`') {
      let end = i + 1;
      while (line[end] === '`') end++;
      const length = end - i;
      const close = closer(length, end);
      if (close === undefined) {
        words(line.slice(i, end));
        i = end;
      } else {
        words(line.slice(end, close), link === undefined);
        i = close + length;
      }
      continue;
    }
    if (sign === '[' && link === undefined) {
      LINK.lastIndex = i;
      const found = LINK.exec(line);
      const [, label, address] = found ?? [];
      if (
        label !== undefined &&
        address !== undefined &&
        MarkedLink.isSafe(address)
      ) {
        // `lastIndex` читается до рекурсии: выражение общее.
        i = LINK.lastIndex;
        tokenize(label, out, address);
        continue;
      }
    }
    if (sign === '*' || sign === '~') {
      let end = i + 1;
      while (line[end] === sign) end++;
      const raw = line.slice(i, end);
      const styles = stylesOfRun(sign, raw.length);
      if (styles.length === 0) words(raw);
      else {
        out.push({
          raw,
          styles,
          canOpen: /\S/.test(line[end] ?? ' '),
          canClose: /\S/.test(line[i - 1] ?? ' '),
          paired: new Set(),
          ...at,
        });
      }
      i = end;
      continue;
    }
    words(sign);
    i++;
  }
};

/** Пары по каждому стилю: первый открывающий и ближайший закрывающий после него. */
const pair = (tokens: readonly Token[]): void => {
  for (const style of ['bold', 'italic', 'strike'] as const) {
    let open: Mark | undefined;
    for (const token of tokens) {
      if (!isMark(token) || !token.styles.includes(style)) continue;
      if (open === undefined) {
        if (token.canOpen) open = token;
      } else if (token.canClose) {
        open.paired.add(style);
        token.paired.add(style);
        open = undefined;
      }
    }
  }
};

/** Фрагменты строки под стилями `base`, которые действуют на всю строку. */
export const parseInline = (
  line: string,
  base: readonly TextStyle[],
): MarkedFragment[] => {
  const tokens: Token[] = [];
  tokenize(line, tokens);
  pair(tokens);
  const active = new Set<Toggle>();
  // Код берёт из внешних стилей только цитату.
  const quote = base.filter((style) => style === 'quote');
  const out: MarkedFragment[] = [];
  for (const token of tokens) {
    if (!isMark(token)) {
      out.push(
        fragmentOf(
          token.text,
          token.code ? ['code', ...quote] : [...base, ...active],
          token.link,
        ),
      );
      continue;
    }
    if (token.paired.size < token.styles.length) {
      // Знаки без пары остаются словами; из `***` — лишние.
      const used = [...token.paired].reduce(
        (sum, style) => sum + (style === 'bold' ? 2 : 1),
        0,
      );
      out.push(
        fragmentOf(token.raw.slice(used), [...base, ...active], token.link),
      );
    }
    for (const style of token.paired) {
      if (!active.delete(style)) active.add(style);
    }
  }
  return out;
};
