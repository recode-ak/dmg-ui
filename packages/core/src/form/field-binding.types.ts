import type { FormField } from './input-form.types';

/** Вариант поля в привязке: значение, подпись и выбор человека. */
export type BoundChoice = {
  /** Значение варианта — как у поля входа. */
  readonly value: string | number | boolean;
  /** Подпись варианта из кода экрана. */
  readonly label: string;
  /** Вариант выбран сейчас. */
  readonly chosen: boolean;
  /** Причина, по которой вариант не добавить; у доступного ключа нет. */
  readonly blocked?: string;
};

/**
 * Привязка поля к вводу: данные для виджета и обработчики человека. Привязка
 * живёт до следующего изменения формы, обработчики — всю жизнь формы.
 * @see docs/decisions.md D-UI-135
 */
export type FieldBinding = {
  /** Поле формы — то же, что `InputForm.field(name)`. */
  readonly field: FormField;
  /** Значение для текстового ввода: у секрета пусто, дата — показом человека. */
  readonly text: string;
  /** Варианты выбора; у поля без вариантов ключа нет. */
  readonly choices?: readonly BoundChoice[];
  /** Замечания к показу: пусто, пока поле не раскрыто. */
  readonly issues: readonly string[];
  /** Почему с поля нельзя идти дальше: от раскрытия не зависит. */
  readonly reason?: string;
  /** Ввод человека: приведение по виду поля делает форма. */
  readonly onInput: (raw: string | number | boolean) => void;
  /** Переключить вариант; недоступный вариант молчит. */
  readonly onToggle: (value: string | number | boolean) => void;
  /** Человек ушёл с поля: замечания поля раскрываются. */
  readonly onBlur: () => void;
};

/** Что привязке нужно от формы: поле, причина и действия человека. */
export type FieldBindingForm = {
  /** Поле формы по имени; нет поля — `CodeDefect`. */
  field(name: string): FormField;
  /** Почему с поля нельзя идти дальше (текст причины). */
  blockOf(name: string): string | undefined;
  /** Почему вариант набора не добавить: невыбранный при набранном пределе. */
  toggleBlock(
    name: string,
    value: string | number | boolean,
  ): string | undefined;
  /** Ввод человека строкой, числом или признаком. */
  enter(name: string, raw: string | number | boolean): void;
  /** Переключить вариант набора. */
  toggle(name: string, value: string | number | boolean): void;
  /** Человек ушёл с поля: раскрыть его замечания. */
  leave(name: string): void;
};
