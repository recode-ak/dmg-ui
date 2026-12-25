import { MarkedLink } from './marked-link';
import type { MarkedFragment, TextStyle } from './marked-text.types';

/** Знаки выделения по стилям. */
const TOGGLES = { bold: '**', italic: '*', strike: '~~' } as const;

/** Знак строки с его оформлением. */
type Char = {
  readonly c: string;
  readonly styles: readonly TextStyle[];
  readonly link?: string;
  /** Знаки — слова при любой записи: код и блок, записанный словами. */
  readonly literal: boolean;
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

/**
 * Одна строка: знаки, экранирование, ссылки и код; цитата — по знакам и краям.
 * `typed` — набранное человеком: его знаки в словах остаются разметкой.
 */
const writeLine = ({ chars, quotedEdge }: Line, typed: boolean): string => {
  const raw = chars.map((char) => char.c).join('');
  const quoted =
    chars.length === 0
      ? quotedEdge
      : chars.some((char) => char.styles.includes('quote'));
  const at = marks(chars);
  /** Запись поставит здесь знаки `~~`. */
  const struck = chars.some((char) => char.styles.includes('strike'));
  const strikes = struck || raw.includes('~~');
  const brackets = raw.includes('](');
  // Пробел после решёток: знаки за ним в записанной строке сделали бы её заголовком.
  const heading = /^#{1,6}\s/.test(raw);
  const reserved = ({ c, link }: Char, i: number): boolean =>
    c === '\\' ||
    c === '`' ||
    c === '*' ||
    (c === '~' && strikes) ||
    ((c === '[' || c === ']') && (brackets || link !== undefined)) ||
    (i === 0 && (c === '>' || (c === '#' && heading)));
  /** Тильда без соседней тильды: не набранный знак, а слово. */
  const lone = (i: number) =>
    chars[i - 1]?.c !== '~' && chars[i + 1]?.c !== '~';
  /** Нечётный ряд набранных косых в конце: он снял бы следующий знак. */
  let odd = false;
  /**
   * В набранном сверх кода — только скобки в подписи ссылки и одиночная `~`
   * при зачёркнутом: со знаками `~~` она дала бы ряд из трёх. Знак, который
   * человек уже экранировал, второй раз не экранируется.
   */
  const escaped = (char: Char, i: number): boolean => {
    if (!typed || char.literal) return reserved(char, i);
    if (odd) return false;
    if (char.link !== undefined && '[]'.includes(char.c)) return true;
    return char.c === '~' && struck && lone(i);
  };
  let out = '';
  /** Знак самой записи. */
  const put = (sign: string) => {
    if (sign === '') return;
    if (odd) out += '\\';
    out += sign;
    odd = false;
  };
  /** Кавычка после кода: внутри него косая ничего не снимает. */
  const endCode = () => {
    out += '`';
    odd = false;
  };
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i] as Char;
    const prev = chars[i - 1];
    const code = isCode(char);
    if (isCode(prev) && !code) endCode();
    if (prev?.link !== undefined && prev.link !== char.link) {
      put(`](${prev.link})`);
    }
    put(at[i] ?? '');
    if (char.link !== undefined && prev?.link !== char.link) put('[');
    if (code && !isCode(prev)) put('`');
    if (!code && escaped(char, i)) {
      put('\\');
      out += char.c;
    } else {
      out += char.c;
      odd = char.c === '\\' && !odd;
    }
  }
  const last = chars.at(-1);
  if (isCode(last)) endCode();
  if (last?.link !== undefined) put(`](${last.link})`);
  put(at[chars.length] ?? '');
  if (!quoted) return out;
  return out === '' ? '>' : `> ${out}`;
};

/**
 * Фрагмент к записи: блок кода — без прочего оформления; с тройными кавычками внутри он закрылся бы раньше — пишется
 * словами. Небезопасный адрес снимается, скобки адреса — процентами.
 */
const prepare = ({
  text,
  styles,
  link,
}: MarkedFragment): MarkedFragment & { readonly literal: boolean } => {
  if (styles.includes('codeBlock')) {
    const literal = text.includes('```');
    return { text, styles: literal ? [] : ['codeBlock'], literal };
  }
  const literal = styles.includes('code');
  if (link === undefined || !MarkedLink.isSafe(link)) {
    return { text, styles, literal };
  }
  return {
    text,
    styles,
    literal,
    link: link.replaceAll('(', '%28').replaceAll(')', '%29'),
  };
};

/** Фрагменты → строка с лёгким markdown; блок кода встаёт на свои строки. */
export const writeMarked = (
  fragments: readonly MarkedFragment[],
  typed = false,
): string => {
  const out: string[] = [];
  const open = (): Line => ({ chars: [], quotedEdge: false });
  let line = open();
  /** Последним записан блок кода: его строка кончена. */
  let afterBlock = false;
  const flush = () => {
    out.push(writeLine(line, typed));
    line = open();
  };
  // Соседние блоки кода не склеиваются: на стыке вышли бы тройные кавычки.
  for (const { text, styles, link, literal } of fragments.map(prepare)) {
    if (text === '') continue;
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
        line.chars.push({ c, styles, literal, ...at });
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
