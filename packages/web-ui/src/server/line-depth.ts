/**
 * Вложена ли строка JSON глубже `limit` (`[` и `{`): один проход без разбора,
 * скобки внутри строк и экранирование учтены. На не-JSON ответ — счёт скобок
 * вне кавычек; разбор такую строку всё равно отвергнет. Нужен до
 * `JSON.parse`: глубокое значение дорого тому, кто его потом обходит —
 * `JSON.stringify` в логе операций стоит секунду на кадр (D-UI-287).
 */
export const deeperThan = (text: string, limit: number): boolean => {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '\\') i += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === '[' || char === '{') {
      depth += 1;
      if (depth > limit) return true;
    } else if (char === ']' || char === '}') {
      depth -= 1;
    }
  }
  return false;
};
