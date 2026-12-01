import type { MessageOption } from './message.types';

/** Ряд вариантов; ряд шире предела режется на несколько. */
type Group = readonly MessageOption[];

/**
 * Ряды вариантов сообщения (D-UI-137) — одна точка раскладки: соседние
 * варианты с одним ключом `row` идут одним рядом, вариант без ключа — своей
 * строкой, несоседние с одним ключом — разными рядами (ключ не собирает их
 * через чужие). Ряд шире `width` режется на куски по `width`, последний
 * короче; без `width` резки нет. Порядок и число вариантов не меняются:
 * ряды — только раскладка, каждая кнопка в ряду — тот же вариант.
 * @see message-rows.test.ts
 */
export class MessageRows {
  private constructor(private readonly options: readonly MessageOption[]) {}

  /** Варианты по порядку → ряды; `width` — предел кнопок в ряду. */
  static of(
    options: readonly MessageOption[],
    width?: number,
  ): readonly Group[] {
    if (width !== undefined && (!Number.isInteger(width) || width < 1)) {
      throw new Error('MessageRows: предел ряда — целое больше нуля');
    }
    return new MessageRows(options).rows(width);
  }

  private rows(width: number | undefined): readonly Group[] {
    const groups = this.grouped();
    if (width === undefined) return groups;
    return groups.flatMap((group) => MessageRows.cut(group, width));
  }

  /** Соседние варианты с одним ключом — вместе; без ключа — по одному. */
  private grouped(): readonly Group[] {
    const groups: MessageOption[][] = [];
    let open: MessageOption[] | undefined;
    let key: string | undefined;
    for (const option of this.options) {
      const row = MessageRows.keyOf(option);
      if (row === undefined) {
        open = undefined;
        key = undefined;
        groups.push([option]);
        continue;
      }
      if (open !== undefined && key === row) {
        open.push(option);
        continue;
      }
      open = [option];
      key = row;
      groups.push(open);
    }
    return groups;
  }

  private static cut(group: Group, width: number): readonly Group[] {
    if (group.length <= width) return [group];
    const chunks: Group[] = [];
    for (let start = 0; start < group.length; start += width) {
      chunks.push(group.slice(start, start + width));
    }
    return chunks;
  }

  /**
   * Ключ ряда варианта; пустая строка вместо ключа — дефект общей части
   * (ERR-06): в тексте броска только класс, без подписи и ссылки варианта.
   */
  private static keyOf(option: MessageOption): string | undefined {
    if (option.row === undefined) return undefined;
    if (option.row === '') {
      throw new Error('MessageRows: пустой ключ ряда у варианта');
    }
    return option.row;
  }
}
