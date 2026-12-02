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

/** Поле схемы по пути: схема поля (одна из веток — у `anyOf` / `oneOf` их несколько). */
export type FieldNode = {
  readonly path: string;
  readonly node: Record<string, unknown>;
};

/** Путь поля с меткой персональных данных (`F.sensitive`) или секрета (`F.secret`). */
export type MarkedField = {
  readonly path: string;
  readonly mark: 'sensitive' | 'secret';
};
