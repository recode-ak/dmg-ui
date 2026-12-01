import type { FieldCondition } from './field-condition.types';

/**
 * Часть описания поля, нужная видимости: имя, обязательность, условие и
 * признак секрета. Ей отвечает и поле схемы, и поле формы.
 */
export type FieldWithCondition = {
  readonly name: string;
  readonly optional: boolean;
  readonly when?: FieldCondition;
  readonly whenOptional?: true;
  readonly secret?: true;
};
