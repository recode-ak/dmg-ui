import { FieldDate } from '../schema/field-date';
import { FieldDescription } from '../schema/field-description';
import type { Place } from '../screen/action-context.types';
import { FORM_TEXTS } from './input-form.const';
import type { FormField, SummaryRow } from './input-form.types';

/**
 * Итог формы для подтверждения перед отправкой: на каждое поле — подпись,
 * текст «Подпись: значение» и признак изменения. Значение секрета не
 * показывается: только «задано» или «не задано».
 */
export class FormSummary {
  private constructor(private readonly fields: readonly FormField[]) {}

  static of(fields: readonly FormField[]): FormSummary {
    return new FormSummary(fields);
  }

  /** Строки итога в порядке полей; место задаёт язык и зону дат. */
  rows(place: Place): readonly SummaryRow[] {
    return this.fields.map((field) => {
      const { name, label, changed } = field;
      return {
        name,
        label,
        text: `${label}: ${this.value(field, place)}`,
        changed,
      };
    });
  }

  /**
   * Значение для человека: подписи выбранных вариантов через запятую, подпись
   * варианта, «Да»/«Нет», дата, «—».
   */
  private value(field: FormField, place: Place): string {
    if (FieldDescription.secret(field)) {
      return field.assigned ? FORM_TEXTS.secretSet : FORM_TEXTS.secretUnset;
    }
    const { value } = field;
    if (Array.isArray(value)) {
      return value.length === 0
        ? FORM_TEXTS.empty
        : value.map((item) => this.labelOf(field, item)).join(', ');
    }
    if (value === undefined || value === '') return FORM_TEXTS.empty;
    const choice = field.choices?.find((item) => item.value === value);
    if (choice !== undefined) return choice.label;
    if (typeof value === 'boolean') {
      return value ? FORM_TEXTS.yes : FORM_TEXTS.no;
    }
    if (field.kind === 'date' && field.format !== undefined) {
      return FieldDate.of(field.format, place.timeZone).show(String(value));
    }
    return String(value);
  }

  /** Подпись варианта набора; без варианта от кода подпись — само значение. */
  private labelOf(field: FormField, value: string): string {
    const choice = field.choices?.find((item) => String(item.value) === value);
    return choice === undefined ? value : choice.label;
  }
}
