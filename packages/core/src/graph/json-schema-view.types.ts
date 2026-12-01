/** Поле первого уровня схемы, вид которого человек вводом не задаёт. */
export type UnsupportedField = {
  readonly name: string;
  readonly kind: 'array' | 'object';
};

/** Поле первого уровня схемы с условием видимости и его сырым `when`. */
export type ConditionsField = {
  readonly field: string;
  readonly when: unknown;
};
