import type { Choice, InputForm } from 'dmg-ui';
import type { WizardEntry } from './wizard.types';

/** Строка номера варианта: только цифры. */
const NUMBER = /^[0-9]+$/;

/** Разделители набора: пробел, запятая, точка с запятой. */
const SEPARATORS = /[\s,;]+/;

const FENCE = '```';

/** Всё сообщение от тройных кавычек до тройных кавычек; внутри — группа. */
const FENCED = /^```([\s\S]*)```$/;

/** Строка открывающих кавычек без текста: пустая или с одним словом языка. */
const LANGUAGE_LINE = /^(?:[A-Za-z][\w+#.-]*)?[ \t\r]*\n/;

const ENTERED: WizardEntry = { kind: 'entered' };
const UNCLEAR: WizardEntry = { kind: 'unclear' };

/**
 * Разбор текста человека полю: у одиночного выбора — подпись, затем номер
 * `1…n` (подпись важнее номера), у набора — токены номерами или подписями,
 * у скаляра — строка как есть, у поля с оформлением (`marked`) — строка с
 * markdown. Значение приводит и проверяет ядро формы
 * (`InputForm.enter`); непонятное до формы не доходит — поле ждёт.
 * @see wizard-answer.test.ts
 */
export class WizardAnswer {
  constructor(private readonly form: InputForm) {}

  /**
   * Текст полю `name`: принято ядром или не понято каналом. `marked` — тот же
   * текст с оформлением мессенджера; берёт его только поле с меткой.
   */
  apply(name: string, text: string, marked?: string): WizardEntry {
    const field = this.form.field(name);
    if (field.kind === 'choices') {
      return this.set(name, text, field.choices ?? []);
    }
    const choices = field.choices;
    if (choices !== undefined) return this.single(name, text, choices);
    this.form.enter(
      name,
      field.marked === true
        ? (marked ?? WizardAnswer.unfenced(text, field.value))
        : text,
    );
    return ENTERED;
  }

  /**
   * Сообщение целиком в тройных кавычках, набранных знаками, — его содержимое
   * (D-UI-231): так человек присылает обратно прежний текст. Слова за
   * открывающими кавычками — язык, только когда это одно латинское слово на
   * своей строке. Внешние кавычки снимаются, когда внутренних столько же,
   * сколько в прежнем значении (`prior`), или внутренних нет, а прежнее само
   * не обёрнуто целиком; иначе это куски кода — как набрано.
   */
  private static unfenced(text: string, prior: unknown): string {
    const whole = FENCED.exec(text.trim())?.[1];
    if (whole === undefined) return text;
    const before = typeof prior === 'string' ? prior.trim() : '';
    const inner = WizardAnswer.fences(whole);
    const bare = inner === 0 && !FENCED.test(before);
    if (!bare && inner !== WizardAnswer.fences(before)) return text;
    const body = whole.replace(LANGUAGE_LINE, '').replace(/\r?\n$/, '');
    return body.trim() === '' ? text : body;
  }

  /** Сколько раз в строке тройные кавычки. */
  private static fences(source: string): number {
    return source.split(FENCE).length - 1;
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
}
