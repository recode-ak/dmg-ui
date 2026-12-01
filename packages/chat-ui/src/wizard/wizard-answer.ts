import type { Choice, FormField, InputForm } from 'dmg-ui';
import type { WizardEntry } from './wizard.types';

/** Строка номера варианта: только цифры. */
const NUMBER = /^[0-9]+$/;

/** Разделители набора: пробел, запятая, точка с запятой. */
const SEPARATORS = /[\s,;]+/;

const ENTERED: WizardEntry = { kind: 'entered' };
const UNCLEAR: WizardEntry = { kind: 'unclear' };

/**
 * Разбор текста человека полю: у одиночного выбора — подпись, затем номер
 * `1…n` (подпись важнее номера), у набора — токены номерами или подписями,
 * у скаляра — строка как есть. Значение приводит и проверяет ядро формы
 * (`InputForm.enter`); непонятное до формы не доходит — поле ждёт.
 * @see wizard-answer.test.ts
 */
export class WizardAnswer {
  constructor(private readonly form: InputForm) {}

  /** Текст полю `name`: принято ядром или не понято каналом. */
  apply(name: string, text: string): WizardEntry {
    const field = this.fieldOf(name);
    if (field.kind === 'choices') {
      return this.set(name, text, field.choices ?? []);
    }
    const choices = field.choices;
    if (choices !== undefined) return this.single(name, text, choices);
    this.form.enter(name, text);
    return ENTERED;
  }

  /** Одиночный выбор: точная подпись, затем номер; иначе — не понято. */
  private single(
    name: string,
    text: string,
    choices: readonly Choice[],
  ): WizardEntry {
    const choice = WizardAnswer.find(text, choices);
    if (choice === undefined) return UNCLEAR;
    this.form.enter(name, choice.value);
    return ENTERED;
  }

  /**
   * Набор: номера и подписи через разделители; непонятный токен отвергает
   * строку целиком. Порядок и повторы приводит ядро — по порядку вариантов.
   */
  private set(
    name: string,
    text: string,
    choices: readonly Choice[],
  ): WizardEntry {
    const tokens = text.split(SEPARATORS).filter((token) => token !== '');
    if (tokens.length === 0) return UNCLEAR;
    const picked: string[] = [];
    for (const token of tokens) {
      const choice = WizardAnswer.find(token, choices);
      if (choice === undefined) return UNCLEAR;
      picked.push(String(choice.value));
    }
    this.form.enter(name, picked);
    return ENTERED;
  }

  /** Вариант по точной подписи, затем по номеру `1…n`; нет такого — `undefined`. */
  private static find(
    text: string,
    choices: readonly Choice[],
  ): Choice | undefined {
    const byLabel = choices.find((choice) => choice.label === text);
    if (byLabel !== undefined) return byLabel;
    if (!NUMBER.test(text)) return undefined;
    return choices[Number(text) - 1];
  }

  /** Поле формы по имени; нет поля — дефект вызова. */
  private fieldOf(name: string): FormField {
    const field = this.form.fields().find((item) => item.name === name);
    if (field === undefined) throw new Error(`Мастер: нет поля ${name}`);
    return field;
  }
}
