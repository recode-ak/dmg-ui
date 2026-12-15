/** Ключи разделов справки о беседе; порядок — порядок показа. */
export const HELP_SECTION_KEYS = [
  'buttons',
  'input',
  'more',
  'notices',
  'commands',
] as const;

/**
 * Ревизии смысла разделов справки пакета. Тексты пакета
 * (`HELP_SECTION_TEXTS`) их не несут: ревизию раздела продукт пишет в своих
 * текстах (`HelpTexts`) числом; пакет меняет смысл раздела — число здесь
 * растёт, и тексты продукта с прежней ревизией не собираются (`tsc`).
 */
export const HELP_SECTION_REVISIONS = {
  buttons: 1,
  input: 1,
  more: 1,
  notices: 1,
  commands: 1,
} as const satisfies Readonly<
  Record<(typeof HELP_SECTION_KEYS)[number], number>
>;
