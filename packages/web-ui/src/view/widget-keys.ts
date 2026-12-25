import type { FieldBinding } from 'dmg-ui';
import { WIDGET_LIMITS } from './widget.const';

/**
 * Ключ виджета по привязке поля — единственный выбор ввода на странице, без
 * DOM и подписки. Правила идут сверху вниз: секрет, набор вариантов, да/нет,
 * ряд, выбор до порога, список, число, дата по формату, длинный текст и текст с
 * оформлением.
 * Флажок — только у да/нет с начальным значением (правка, умолчание): без
 * него нужен явный выбор «Да»/«Нет», как в чате, и поле идёт радио. Признак —
 * начальное значение, а не текущее: виджет не меняется после первого выбора.
 * @see WIDGET_LIMITS
 */
export const WidgetKeys = {
  of(binding: FieldBinding): string {
    const { field } = binding;
    if (field.secret === true) return 'secret';
    if (field.kind === 'choices') return 'checkboxes';
    if (
      field.kind === 'boolean' &&
      !field.optional &&
      field.initial !== undefined &&
      field.choices?.length === 2
    ) {
      return 'checkbox';
    }
    if (field.choices !== undefined && field.layout === 'row') return 'scale';
    if (
      field.choices !== undefined &&
      !field.optional &&
      field.choices.length <= WIDGET_LIMITS.radioMax
    ) {
      return 'radio';
    }
    if (field.choices !== undefined) return 'select';
    if (field.kind === 'number') return 'number';
    if (field.kind === 'date') {
      return field.format === undefined || field.format === 'date'
        ? 'date'
        : 'datetime';
    }
    if (field.long === true || field.marked === true) return 'textarea';
    return 'text';
  },
};
