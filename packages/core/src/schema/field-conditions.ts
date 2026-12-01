import * as v from 'valibot';
import type { FieldCondition } from './field-condition.types';

/** Значение условия `in`: скаляр поля входа. */
const SCALAR = v.union([v.string(), v.number(), v.boolean()]);

/** Имя поля условия: непустая строка. */
const FIELD_NAME = v.pipe(v.string(), v.nonEmpty());

/**
 * Схема языка условий. `v.lazy` нужен из-за вложенности: `all`, `any` и `not`
 * держат те же условия. Объекты строгие: лишний ключ (`{ all, field }`,
 * `{ field, in, filled }`) — «не разобрано», а не тихо угаданное условие.
 */
const CONDITION: v.GenericSchema<FieldCondition> = v.lazy(() =>
  v.union([
    v.strictObject({
      field: FIELD_NAME,
      in: v.pipe(v.array(SCALAR), v.minLength(1)),
    }),
    v.strictObject({ field: FIELD_NAME, filled: v.literal(true) }),
    v.strictObject({ all: v.pipe(v.array(CONDITION), v.minLength(1)) }),
    v.strictObject({ any: v.pipe(v.array(CONDITION), v.minLength(1)) }),
    v.strictObject({ not: CONDITION }),
  ]),
);

/**
 * Язык условий видимости поля: разбор данных JSON, ссылки на поля и
 * вычисление по значениям. Разбор тотален: на сыром вводе сервера любая форма
 * значения — «не разобрано» или «не выполнено», а не бросок. Методы
 * статические: разбор и вычисление состояния не держат.
 */
export class FieldConditions {
  private constructor() {}

  /** Условие из данных JSON; неподходящая форма — `undefined`, без броска. */
  static parse(raw: unknown): FieldCondition | undefined {
    const parsed = v.safeParse(CONDITION, raw);
    return parsed.success ? parsed.output : undefined;
  }

  /** Поля, на которые ссылается условие, по порядку вложенности. */
  static refs(condition: FieldCondition): readonly string[] {
    if ('all' in condition) return condition.all.flatMap(FieldConditions.refs);
    if ('any' in condition) return condition.any.flatMap(FieldConditions.refs);
    if ('not' in condition) return FieldConditions.refs(condition.not);
    return [condition.field];
  }

  /**
   * Условие выполнено на значениях. `in` у скаляра — строгое равенство с
   * вариантом (тип не приводится), у набора — непустое пересечение;
   * `filled` — значение не пусто. Имя из прототипа объекта значением не
   * считается.
   */
  static holds(
    condition: FieldCondition,
    values: Readonly<Record<string, unknown>>,
  ): boolean {
    if ('all' in condition) {
      return condition.all.every((item) => FieldConditions.holds(item, values));
    }
    if ('any' in condition) {
      return condition.any.some((item) => FieldConditions.holds(item, values));
    }
    if ('not' in condition)
      return !FieldConditions.holds(condition.not, values);
    const value = FieldConditions.valueOf(values, condition.field);
    return 'in' in condition
      ? FieldConditions.intersects(condition.in, value)
      : FieldConditions.filled(value);
  }

  /**
   * Значение поля по имени: только своё свойство записи. Значение скрытого
   * поля сюда не попадает — его отсекает `FieldVisibility`.
   */
  private static valueOf(
    values: Readonly<Record<string, unknown>>,
    field: string,
  ): unknown {
    return Object.hasOwn(values, field) ? values[field] : undefined;
  }

  /** `in`: вариант совпал со скаляром или набор поля пересекается с вариантами. */
  private static intersects(
    options: readonly (string | number | boolean)[],
    value: unknown,
  ): boolean {
    if (Array.isArray(value)) {
      return value.some((item) => options.some((option) => option === item));
    }
    if (!FieldConditions.isScalar(value)) return false;
    return options.some((option) => option === value);
  }

  /** `filled`: значение есть — не `undefined`, не `null`, не `''` и не пустой набор. */
  private static filled(value: unknown): boolean {
    if (value === undefined || value === null || value === '') return false;
    return !(Array.isArray(value) && value.length === 0);
  }

  private static isScalar(value: unknown): value is string | number | boolean {
    return (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    );
  }
}
