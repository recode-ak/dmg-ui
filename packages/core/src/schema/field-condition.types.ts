/**
 * Условие видимости поля — данные JSON: их кладёт в метаданные схемы
 * `fieldWhen`, читают форма и сервер (одна точка — `FieldVisibility`) и граф
 * (правило UI-40). Условие не функция: функция не видна ни в JSON Schema, ни
 * на проводе канала.
 */
export type FieldCondition =
  | {
      readonly field: string;
      readonly in: readonly (string | number | boolean)[];
    }
  | { readonly field: string; readonly filled: true }
  | { readonly all: readonly FieldCondition[] }
  | { readonly any: readonly FieldCondition[] }
  | { readonly not: FieldCondition };
