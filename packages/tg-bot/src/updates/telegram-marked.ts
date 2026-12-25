import { type MarkedFragment, MarkedText, TEXT_STYLES } from 'dmg-ui/text';

/** Сущность сообщения Bot API после схемы апдейта; смещения — в UTF-16. */
type Entity = {
  readonly type: string;
  readonly offset: number;
  readonly length: number;
  readonly url?: unknown;
  readonly language?: unknown;
};

/** Переводимая сущность в пределах текста: стиль или ссылка. */
type Range = {
  readonly start: number;
  readonly end: number;
  readonly style?: MarkedFragment['styles'][number];
  readonly link?: string;
  readonly language?: string;
};

/** Стиль по типу сущности; прочие типы — слова. */
const STYLES: Readonly<Record<string, Range['style']>> = {
  bold: 'bold',
  italic: 'italic',
  strikethrough: 'strike',
  code: 'code',
  pre: 'codeBlock',
  blockquote: 'quote',
  expandable_blockquote: 'quote',
};

/** Сущность → отрезок внутри текста; непереводимая или пустая — `undefined`. */
const rangeOf = (text: string, entity: Entity): Range | undefined => {
  const { type, offset, length, url, language } = entity;
  const start = Math.max(offset, 0);
  const end = Math.min(offset + length, text.length);
  if (end <= start) return undefined;
  if (type === 'text_link') {
    return typeof url === 'string' ? { start, end, link: url } : undefined;
  }
  const style = Object.hasOwn(STYLES, type) ? STYLES[type] : undefined;
  if (style === undefined) return undefined;
  return style === 'codeBlock' && typeof language === 'string'
    ? { start, end, style, language }
    : { start, end, style };
};

/**
 * Границы отрезков с одним оформлением. Внутри блока кода границ нет: иначе
 * он распался бы на два.
 */
const cutsOf = (length: number, ranges: readonly Range[]): number[] => {
  const blocks = ranges.filter((range) => range.style === 'codeBlock');
  const cuts = new Set([0, length]);
  for (const { start, end } of ranges) cuts.add(start).add(end);
  return [...cuts]
    .filter((cut) => !blocks.some((b) => b.start < cut && cut < b.end))
    .sort((a, b) => a - b);
};

/**
 * Оформление сообщения Telegram → строка с лёгким markdown (D-UI-231).
 * Набранные человеком знаки остаются разметкой (`MarkedText.typed`).
 * Переводить нечего — `undefined`: строка равна тексту.
 */
export const TelegramMarked = {
  of(
    text: string,
    entities: readonly Entity[] | undefined,
  ): string | undefined {
    const ranges = (entities ?? [])
      .map((entity) => rangeOf(text, entity))
      .filter((range) => range !== undefined);
    if (ranges.length === 0) return undefined;
    // Весь текст одним блоком кода — это сама строка с разметкой, дословно.
    // `language` — слово, набранное сразу за кавычками: первая строка текста.
    const [block, second] = ranges.filter((r) => r.style === 'codeBlock');
    if (
      block !== undefined &&
      second === undefined &&
      text.slice(0, block.start).trim() === '' &&
      text.slice(block.end).trim() === ''
    ) {
      const content = text.slice(block.start, block.end);
      return block.language ? `${block.language}\n${content}` : content;
    }
    const cuts = cutsOf(text.length, ranges);
    const fragments: MarkedFragment[] = cuts.slice(1).map((end, i) => {
      const start = cuts[i] ?? 0;
      const over = ranges.filter((r) => r.start <= start && r.end >= end);
      const link = over.find((r) => r.link !== undefined)?.link;
      return {
        text: text.slice(start, end),
        styles: TEXT_STYLES.filter((style) =>
          over.some((r) => r.style === style),
        ),
        ...(link === undefined ? {} : { link }),
      };
    });
    return MarkedText.typed(fragments);
  },
} as const;
