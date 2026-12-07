/** Символы разметки Mermaid и их замена на сущность Mermaid. */
const ESCAPED: ReadonlyMap<string, string> = new Map([
  ['#', '#35;'],
  ['"', '#quot;'],
  ['&', '#amp;'],
  ['<', '#lt;'],
  ['>', '#gt;'],
  ['|', '#124;'],
  ['`', '#96;'],
]);

/** Символ, который в `id` узла остаётся как есть. */
const PLAIN = /^[A-Za-z0-9]$/;

/**
 * `id` узла диаграммы: `n_` и `id` графа, где каждый символ вне `[A-Za-z0-9]`
 * заменён на код своего символа в шестнадцатеричной записи: `_` и два знака до
 * U+00FF, `_u` и шесть знаков начиная с U+0100. Префикс `u` не входит в
 * шестнадцатеричные цифры, поэтому кодирование инъективно (разбор однозначен);
 * оно не совпадает и со словами Mermaid (`end`, `graph`). Перебор — по кодовым
 * точкам, поэтому эмодзи кодируется одной записью.
 * Функция, а не класс: преобразование без состояния (biome `noStaticOnlyClass`).
 */
export function mermaidId(id: string): string {
  let text = 'n_';
  for (const char of id) {
    if (PLAIN.test(char)) {
      text += char;
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    text +=
      code <= 0xff
        ? `_${code.toString(16).padStart(2, '0')}`
        : `_u${code.toString(16).padStart(6, '0')}`;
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
