import { FORM_TEXTS, type FormField, type InputForm } from 'dmg-ui';

/**
 * Ворота шага: можно ли уйти с поля и отправить итог. Канал не решает,
 * готово ли поле, — он спрашивает ядро (`blockOf`, `readiness`); ворота
 * только читают форму и отдают причину текстом, а кнопка с причиной
 * показывается отключённой, причина — на нажатие.
 * @see wizard-gate.test.ts
 */
export class WizardGate {
  constructor(private readonly form: InputForm) {}

  /** Причина, по которой с поля нельзя идти дальше; `undefined` — можно. */
  next(name: string): string | undefined {
    return this.form.blockOf(name);
  }

  /** Причина, по которой нельзя отправить итог; `undefined` — можно. */
  send(): string | undefined {
    return this.form.readiness().reason();
  }

  /**
   * Причина, по которой вариант набора не добавить: невыбранный при набранном
   * пределе. Снять выбранный можно всегда — даже когда набор сверх предела.
   */
  choose(name: string, value: string | number | boolean): string | undefined {
    const field = this.fieldOf(name);
    if (field.kind !== 'choices') return undefined;
    const { value: set, limits } = field;
    const chosen = Array.isArray(set)
      ? set.some((item) => String(item) === String(value))
      : false;
    if (chosen) return undefined;
    const max = limits?.maxLength;
    const count = Array.isArray(set) ? set.length : 0;
    return max !== undefined && count >= max ? FORM_TEXTS.many(max) : undefined;
  }

  /**
   * Есть ли что очищать: значение непустое, у секрета — только введённое
   * сейчас. Заданный на сервере секрет очисткой не снимается: пустой ввод
   * означает «оставить как есть».
   */
  clearShown(name: string): boolean {
    const field = this.fieldOf(name);
    if (field.secret === true) return field.source === 'entered';
    return !WizardGate.blank(field);
  }

  /** Причина, по которой поле нельзя очистить; `undefined` — можно. */
  clearBlock(name: string): string | undefined {
    return this.fieldOf(name).clearable ? undefined : FORM_TEXTS.clearRefused;
  }

  /** Значения поля нет: `undefined`, пустая строка или пустой набор. */
  private static blank(field: FormField): boolean {
    const { value } = field;
    if (value === undefined || value === '') return true;
    return Array.isArray(value) && value.length === 0;
  }

  /** Поле формы по имени; нет поля — дефект вызова. */
  private fieldOf(name: string): FormField {
    const field = this.form.fields().find((item) => item.name === name);
    if (field === undefined) throw new Error(`Мастер: нет поля ${name}`);
    return field;
  }
}
