/** Символы разметки и их код в записи `#NN;`. */
const ESCAPED: ReadonlyMap<string, string> = new Map([
  ['#', '#35;'],
  ['"', '#quot;'],
  ['&', '#amp;'],
  ['<', '#lt;'],
  ['>', '#gt;'],
  ['|', '#124;'],
  ['`', '#96;'],
]);

/**
 * `id` узла диаграммы: `n_` и `id` графа, где каждый символ вне `[A-Za-z0-9]`
 * заменён на `_` и код символа в шестнадцатеричной записи двумя знаками.
 * Кодирование инъективно и не совпадает со словами Mermaid (`end`, `graph`).
 * Функция, а не класс: преобразование без состояния (biome `noStaticOnlyClass`).
 */
export function mermaidId(id: string): string {
  let text = 'n_';
  for (const char of id) {
    text += isPlain(char)
      ? char
      : `_${(char.codePointAt(0) ?? 0).toString(16).padStart(2, '0')}`;
  }
  return text;
}

/**
 * Подпись узла или ребра: один проход по символам, чтобы результат замены не
 * экранировался повторно; перевод строки и возврат каретки — пробел. Эмодзи и
 * кириллица идут как есть. Функция, а не класс: разметка без состояния (biome
 * `noStaticOnlyClass`).
 */
export function mermaidLabel(text: string): string {
  let escaped = '';
  for (const char of text) {
    escaped +=
      ESCAPED.get(char) ?? (char === '\n' || char === '\r' ? ' ' : char);
  }
  return escaped;
}

function isPlain(char: string): boolean {
  return /^[A-Za-z0-9]$/.test(char);
}
