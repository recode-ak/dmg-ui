/** Первые строки списка персон dev-режима: нынешняя и прежняя. */
export type LivePersonsTexts = {
  readonly list: string;
  readonly listBefore: string;
};

/**
 * Разбор ответа `/persona` (D-UI-214): ключ → имя. Прежний список —
 * `ключ — имя`; новый — с номером и ролью в скобках, они снимаются. Первая
 * строка не заголовок — не список.
 * @see live-persons.test.ts
 */
export class LivePersons {
  private constructor() {}

  static parse(
    text: string,
    texts: LivePersonsTexts,
  ): ReadonlyMap<string, string> | undefined {
    const [head, ...rows] = text.split('\n');
    if (head !== texts.list && head !== texts.listBefore) return undefined;
    const numbered = head === texts.list;
    const persons = new Map<string, string>();
    for (const row of rows) {
      const line = numbered ? row.replace(/^\d+\. /, '') : row;
      const at = line.indexOf(' — ');
      if (at < 0) continue;
      const tail = line.slice(at + 3);
      persons.set(
        line.slice(0, at),
        numbered ? LivePersons.withoutRole(tail) : tail,
      );
    }
    return persons;
  }

  /** Без последней сбалансированной группы скобок на конце и пробела перед ней. */
  private static withoutRole(tail: string): string {
    if (!tail.endsWith(')')) return tail;
    let depth = 0;
    for (let at = tail.length - 1; at > 0; at -= 1) {
      if (tail[at] === ')') depth += 1;
      if (tail[at] === '(') depth -= 1;
      if (depth === 0) {
        return tail[at - 1] === ' ' ? tail.slice(0, at - 1) : tail;
      }
    }
    return tail;
  }
}
