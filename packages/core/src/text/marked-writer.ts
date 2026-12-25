import { mergeFragments } from './marked-fragments';
import { MarkedLink } from './marked-link';
import type { MarkedFragment, TextStyle } from './marked-text.types';

/** Знаки выделения по стилям. */
const TOGGLES = { bold: '**', italic: '*', strike: '~~' } as const;

/** Знак строки с его оформлением. */
type Char = {
  readonly c: string;
  readonly styles: readonly TextStyle[];
  readonly link?: string;
};

/** Набираемая строка: знаки и цитата на переводах по её краям. */
type Line = { readonly chars: Char[]; quotedEdge: boolean };

/** Строчный код пишется кавычками; под ссылкой и сама `` ` `` — словами. */
const isCode = (char: Char | undefined): boolean =>
  char?.styles.includes('code') === true &&
  char.link === undefined &&
  char.c !== '`';

/** Знаки выделения по местам строки: пробелы по краям выносятся за них. */
const marks = (chars: readonly Char[]): string[] => {
  const at: string[] = Array(chars.length + 1).fill('');
  for (const style of ['bold', 'italic', 'strike'] as const) {
    const has = (i: number) => {
      const char = chars[i];
      return char?.styles.includes(style) === true && !isCode(char);
    };
    for (let i = 0; i < chars.length; i++) {
      if (!has(i)) continue;
      let end = i;
      while (has(end)) end++;
      let [from, to] = [i, end];
      while (from < to && /\s/.test(chars[from]?.c ?? '')) from++;
      while (to > from && /\s/.test(chars[to - 1]?.c ?? '')) to--;
      if (from < to) {
        at[from] += TOGGLES[style];
        at[to] += TOGGLES[style];
      }
      i = end;
    }
  }
  return at;
};

/** Одна строка: знаки, экранирование, ссылки и код; цитата — по знакам и краям. */
const writeLine = ({ chars, quotedEdge }: Line): string => {
  const raw = chars.map((char) => char.c).join('');
  const quoted =
    chars.length === 0
      ? quotedEdge
      : chars.some((char) => char.styles.includes('quote'));
  const at = marks(chars);
  const strikes =
    raw.includes('~~') || chars.some((char) => char.styles.includes('strike'));
  const brackets = raw.includes('](');
  // Пробел после решёток: знаки за ним в записанной строке сделали бы её заголовком.
  const heading = /^#{1,6}\s/.test(raw);
  const escaped = ({ c, link }: Char, i: number): boolean =>
    c === '\\' ||
    c === '`' ||
    c === '*' ||
    (c === '~' && strikes) ||
    ((c === '[' || c === ']') && (brackets || link !== undefined)) ||
    (i === 0 && (c === '>' || (c === '#' && heading)));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i] as Char;
    const prev = chars[i - 1];
    const code = isCode(char);
    if (isCode(prev) && !code) out += '`';
    if (prev?.link !== undefined && prev.link !== char.link) {
      out += `](${prev.link})`;
    }
    out += at[i];
    if (char.link !== undefined && prev?.link !== char.link) out += '[';
    if (code && !isCode(prev)) out += '`';
    if (!code && escaped(char, i)) out += '\\';
    out += char.c;
  }
  const last = chars.at(-1);
  if (isCode(last)) out += '`';
  if (last?.link !== undefined) out += `](${last.link})`;
  out += at[chars.length];
  if (!quoted) return out;
  return out === '' ? '>' : `> ${out}`;
};

/**
 * Фрагмент к записи: блок кода — без прочего оформления, чтобы соседние
 * склеились; с тройными кавычками внутри он закрылся бы раньше — пишется
 * словами. Небезопасный адрес снимается, скобки адреса — процентами.
 */
const prepare = ({ text, styles, link }: MarkedFragment): MarkedFragment => {
  if (styles.includes('codeBlock')) {
    return { text, styles: text.includes('```') ? [] : ['codeBlock'] };
  }
  if (link === undefined || !MarkedLink.isSafe(link)) return { text, styles };
  return {
    text,
    styles,
    link: link.replaceAll('(', '%28').replaceAll(')', '%29'),
  };
};

/** Фрагменты → строка с лёгким markdown; блок кода встаёт на свои строки. */
export const writeMarked = (fragments: readonly MarkedFragment[]): string => {
  const out: string[] = [];
  const open = (quotedEdge = false): Line => ({ chars: [], quotedEdge });
  let line = open();
  /** Последним записан блок кода: его строка кончена. */
  let afterBlock = false;
  const flush = () => {
    out.push(writeLine(line));
    line = open();
  };
  for (const { text, styles, link } of mergeFragments(fragments.map(prepare))) {
    if (styles.includes('codeBlock')) {
      if (line.chars.length > 0) flush();
      out.push(`\`\`\`\n${text}\n\`\`\``);
      line = open();
      afterBlock = true;
      continue;
    }
    const at = link === undefined ? {} : { link };
    const quote = styles.includes('quote');
    for (const c of text.split('')) {
      if (c !== '\n') {
        line.chars.push({ c, styles, ...at });
        afterBlock = false;
      } else if (afterBlock) {
        afterBlock = false;
      } else {
        line.quotedEdge ||= quote;
        flush();
        line.quotedEdge = quote;
      }
    }
  }
  if (!afterBlock && (line.chars.length > 0 || out.length > 0)) flush();
  return out.join('\n');
};
