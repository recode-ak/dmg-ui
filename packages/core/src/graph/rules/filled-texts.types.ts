/**
 * Элемент `props` с текстами и подписью для нарушения: `у исхода finished`.
 * Описания нет только у выхода из одной строки (R-61).
 */
export type TextItem = {
  readonly what: string;
  readonly texts: { readonly label: string; readonly description?: string };
};
