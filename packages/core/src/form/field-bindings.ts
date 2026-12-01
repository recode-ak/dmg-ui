import { FieldDate } from '../schema/field-date';
import { FieldDescription } from '../schema/field-description';
import type {
  BoundChoice,
  FieldBinding,
  FieldBindingForm,
} from './field-binding.types';
import type { FormObserver } from './form-observer';
import type { FormField } from './input-form.types';

/** Обработчики ввода поля: их держат фреймворки, поэтому они переживают привязку. */
type Handlers = Pick<FieldBinding, 'onInput' | 'onToggle' | 'onBlur'>;

/**
 * Привязки полей к вводу: сборка данных для виджета по имени поля и
 * постоянные обработчики. Привязка одна и та же, пока номер изменения формы
 * тот же; обработчики — на имя поля и одни на всю жизнь формы.
 * @see docs/decisions.md D-UI-135
 */
export class FieldBindings {
  private readonly handlers = new Map<string, Handlers>();
  private items = new Map<string, FieldBinding>();
  private version: number | undefined;

  constructor(
    private readonly form: FieldBindingForm,
    private readonly observer: FormObserver,
    private readonly timeZone: string | undefined,
  ) {}

  /** Привязка поля по имени; нет поля — `CodeDefect` из `field()`. */
  binding(name: string): FieldBinding {
    if (this.version !== this.observer.revision) {
      this.items = new Map();
      this.version = this.observer.revision;
    }
    const known = this.items.get(name);
    if (known !== undefined) return known;
    const made = this.make(name);
    this.items.set(name, made);
    return made;
  }

  /** Данные поля и обработчики; раскрытые замечания — по наблюдателю. */
  private make(name: string): FieldBinding {
    const field = this.form.field(name);
    const reason = this.form.blockOf(name);
    const choices =
      field.choices === undefined ? undefined : this.choicesOf(field);
    return {
      field,
      text: this.textOf(field),
      ...(choices === undefined ? {} : { choices }),
      issues: this.issuesOf(field, reason),
      ...(reason === undefined ? {} : { reason }),
      ...this.handlersOf(name),
    };
  }

  /** Значение для текстового ввода: у секрета пусто, дата — показом человека. */
  private textOf(field: FormField): string {
    if (FieldDescription.secret(field)) return '';
    const { value } = field;
    if (value === undefined) return '';
    if (Array.isArray(value)) return value.join(', ');
    if (
      field.kind === 'date' &&
      field.format !== undefined &&
      field.format !== 'date'
    ) {
      return FieldDate.of(field.format, this.timeZone).show(String(value));
    }
    return String(value);
  }

  /** Варианты с выбором и причиной отказа: предел держит только невыбранный. */
  private choicesOf(field: FormField): readonly BoundChoice[] {
    return (field.choices ?? []).map((choice) => {
      const chosen = FieldBindings.chosenOf(field, choice.value);
      const blocked = chosen
        ? undefined
        : this.form.toggleBlock(field.name, choice.value);
      return {
        value: choice.value,
        label: choice.label,
        chosen,
        ...(blocked === undefined ? {} : { blocked }),
      };
    });
  }

  /** Выбран ли вариант: у набора — вхождением, у одиночного — совпадением. */
  private static chosenOf(
    field: FormField,
    value: string | number | boolean,
  ): boolean {
    const { value: current } = field;
    if (Array.isArray(current)) return current.includes(String(value));
    return current === value;
  }

  /** Замечания к показу: пусто до раскрытия; причина первой, без повтора. */
  private issuesOf(
    field: FormField,
    reason: string | undefined,
  ): readonly string[] {
    if (!this.observer.isShown(field.name)) return [];
    const first = reason === undefined ? [] : [reason];
    return [...first, ...field.issues.filter((text) => text !== reason)];
  }

  /** Обработчики поля — одни на всю жизнь формы, как бы ни менялась привязка. */
  private handlersOf(name: string): Handlers {
    const known = this.handlers.get(name);
    if (known !== undefined) return known;
    const form = this.form;
    const made: Handlers = {
      onInput: (raw) => form.enter(name, raw),
      onToggle: (value) => {
        if (form.toggleBlock(name, value) !== undefined) return;
        form.toggle(name, value);
      },
      onBlur: () => form.leave(name),
    };
    this.handlers.set(name, made);
    return made;
  }
}
