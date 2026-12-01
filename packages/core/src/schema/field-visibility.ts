import { FieldConditions } from './field-conditions';
import { FieldDescription } from './field-description';
import type { FieldWithCondition } from './field-visibility.types';

/** Видимые поля и значения, которые видят условия: скрытое — «нет значения». */
type Visibility = {
  readonly visible: ReadonlySet<string>;
  readonly known: Readonly<Record<string, unknown>>;
};

/**
 * Видимые поля по условиям `fieldWhen` — единственная точка, где считается
 * «видимо ли поле»: её зовут и форма, и сервер, поэтому скрытое поле не может
 * разойтись у них. Один проход сверху вниз: значение скрытого поля для
 * условий ниже — «нет значения», даже если оно осталось в форме; значение
 * секрета в условиях не участвует вовсе.
 */
export class FieldVisibility {
  private constructor(private readonly fields: readonly FieldWithCondition[]) {}

  /** Видимость по полям входа или формы в их порядке. */
  static of(fields: readonly FieldWithCondition[]): FieldVisibility {
    return new FieldVisibility(fields);
  }

  /** Имена видимых полей на значениях; поле без условия видимо всегда. */
  names(values: Readonly<Record<string, unknown>>): ReadonlySet<string> {
    return this.resolve(values).visible;
  }

  /**
   * Видимые условно-обязательные поля без значения — одним списком для формы
   * и сервера: у формы это причина `required`, у сервера — замечание поля.
   * Заполненность своего поля считается по исходным значениям, а `known` (без
   * секрета) — только для условий: иначе заполненный условный секрет был бы
   * «не заполнен» всегда.
   */
  missing(values: Readonly<Record<string, unknown>>): readonly string[] {
    const { visible } = this.resolve(values);
    const missing: string[] = [];
    for (const field of this.fields) {
      if (field.when === undefined) continue;
      if (!FieldDescription.required(field)) continue;
      if (!visible.has(field.name)) continue;
      if (FieldConditions.holds({ field: field.name, filled: true }, values)) {
        continue;
      }
      missing.push(field.name);
    }
    return missing;
  }

  /** Один проход: кто видим и какие значения доходят до условий ниже. */
  private resolve(values: Readonly<Record<string, unknown>>): Visibility {
    const visible = new Set<string>();
    const known: Record<string, unknown> = {};
    for (const field of this.fields) {
      if (field.when !== undefined) {
        if (!FieldConditions.holds(field.when, known)) continue;
      }
      visible.add(field.name);
      if (FieldDescription.secret(field)) continue;
      if (Object.hasOwn(values, field.name)) {
        known[field.name] = values[field.name];
      }
    }
    return { visible, known };
  }
}
