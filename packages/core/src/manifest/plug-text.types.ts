/**
 * Ветка текста вклада по наличию значения (R-63): поле `when` в `data` вклада
 * есть — `text`, нет — `else`; без `else` строки нет. Значения нет у
 * `undefined`, `null`, пустой строки и `false`.
 */
export type PlugTextWhen = {
  readonly when: string;
  readonly text: string;
  readonly else?: string;
};

/**
 * Ветка текста вклада по значению (R-63): значение поля `by` (строка;
 * логическое и число — строкой) выбирает шаблон из `cases`; нет совпадения —
 * `else`, нет и его — строки нет. Ключи сверяет со схемой правило графа.
 */
export type PlugTextBy = {
  readonly by: string;
  readonly cases: Readonly<Record<string, string>>;
  readonly else?: string;
};

/** Ветка текста вклада: шаблон выбирают данные вклада (R-63). */
export type PlugTextBranch = PlugTextWhen | PlugTextBy;

/** Строка текста вклада: шаблон с подстановками `{путь}` или ветка. */
export type PlugTextLine = string | PlugTextBranch;

/** Текст вклада по договору места: одна строка или список (`many`). */
export type PlugTextTemplate = PlugTextLine | readonly PlugTextLine[];
