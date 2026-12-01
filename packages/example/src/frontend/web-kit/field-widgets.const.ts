/**
 * Ключи виджетов примера: встроенные ключи `WidgetKeys` и `person` — выбор из
 * людей примера, который реестр ставит полю по имени (`forField`). Чем
 * рисовать каждый ключ, решает оболочка канала; здесь — только перечень.
 */
export const FIELD_WIDGET_KEYS = [
  'text',
  'number',
  'date',
  'datetime',
  'textarea',
  'checkbox',
  'radio',
  'scale',
  'select',
  'checkboxes',
  'secret',
  'person',
] as const;

/** Ключ виджета примера. */
export type FieldWidgetKey = (typeof FIELD_WIDGET_KEYS)[number];

/**
 * Ключи, у которых выбор человека входит в структуру формы: флажок, радио,
 * шкала и набор флажков пересобираются от нового `chosen`; значение
 * текста, числа, даты, списка, длинного текста и секрета держит сам элемент.
 */
export const CHOSEN_WIDGET_KEYS: ReadonlySet<string> = new Set([
  'checkbox',
  'radio',
  'scale',
  'checkboxes',
]);
