import { err, type Result } from 'dmg-core';
import {
  type AddressJson,
  FORM_TEXTS,
  type FormField,
  type FormRejection,
  type FormSubmission,
  type InputForm,
} from 'dmg-ui';
import { WIZARD_TEXTS } from './wizard.const';
import type {
  WizardCursor,
  WizardFormFactory,
  WizardJson,
  WizardMove,
  WizardRefusal,
  WizardTarget,
} from './wizard.types';
import { WizardAnswer } from './wizard-answer';
import { WizardGate } from './wizard-gate';
import { WizardRoute } from './wizard-route';

const MOVED: WizardMove = { kind: 'moved' };
const SEND: WizardMove = { kind: 'send' };
const UNCLEAR: WizardMove = { kind: 'unclear' };

/**
 * Мастер чата: форма ввода с курсором (поле по имени или итог) и страницей
 * вариантов. Значения, замечания, секрет и ключ повтора держит `InputForm` —
 * мастер только двигает курсор и отвечает на ходы данными, не бросками.
 * Вперёд — следующее видимое поле маршрута; у единственного поля вместо
 * итога — отправка. Текст разбирает `WizardAnswer`, готовность поля спрашивает
 * `WizardGate`; готовность и замечания считает ядро.
 * @see wizard.test.ts
 */
export class Wizard {
  private cursorState: WizardCursor;
  private pageState: number;

  private constructor(
    private readonly serialValue: number,
    private readonly screenValue: number,
    private readonly addressValue: AddressJson,
    private readonly targetValue: WizardTarget,
    private readonly ownedForm: InputForm,
    cursor: WizardCursor,
    page: number,
  ) {
    this.cursorState = cursor;
    this.pageState = page;
  }

  /** Новый мастер: курсор на первом видимом поле, страница 0. */
  static start(
    serial: number,
    screen: number,
    address: AddressJson,
    target: WizardTarget,
    form: InputForm,
  ): Wizard {
    const first = new WizardRoute(form).first();
    return new Wizard(
      serial,
      screen,
      address,
      target,
      form,
      first === undefined
        ? { kind: 'summary' }
        : { kind: 'field', name: first },
      0,
    );
  }

  /** Мастер из снимка; форма не восстановлена — мастера нет. */
  static from(json: WizardJson, forms: WizardFormFactory): Wizard | undefined {
    const form = forms.fromJson(json.address, json.target, json.form);
    return form === undefined
      ? undefined
      : new Wizard(
          json.serial,
          json.screen,
          json.address,
          json.target,
          form,
          json.cursor,
          json.page,
        );
  }

  /** Номер мастера в беседе. */
  serial(): number {
    return this.serialValue;
  }

  /** Номер экрана, чьё действие собирается. */
  screen(): number {
    return this.screenValue;
  }

  /** Адрес экрана, на котором начат ввод. */
  address(): AddressJson {
    return this.addressValue;
  }

  /** Цель ввода: действие или локальное действие с ревизией показа. */
  target(): WizardTarget {
    return this.targetValue;
  }

  /** Форма ввода мастера — единственный держатель значений. */
  form(): InputForm {
    return this.ownedForm;
  }

  /** Курсор; скрытое поле заменяется ближайшим следующим видимым. */
  cursor(): WizardCursor {
    return new WizardRoute(this.ownedForm).normalize(this.cursorState);
  }

  /** Страница вариантов текущего поля. */
  shownPage(): number {
    return this.pageState;
  }

  /** Мастер отложен: беседа показывает другой экран или не показывает ничего. */
  parked(shown: number | undefined): boolean {
    return this.screenValue !== shown;
  }

  /**
   * Продолжение ввода на новом экране: номер экрана и ревизия цели — новые,
   * прочее прежнее. Значения, курсор, страница и база `expectedVersion`
   * остаются у той же формы.
   */
  moved(screen: number, revision: number): Wizard {
    const target = this.targetValue;
    return new Wizard(
      this.serialValue,
      screen,
      this.addressValue,
      target.kind === 'action'
        ? { kind: 'action', action: target.action, revision }
        : { kind: 'local', local: target.local, revision },
      this.ownedForm,
      this.cursor(),
      this.pageState,
    );
  }

  /** Человек что-то ввёл или очистил — в том числе до восстановления. */
  touched(): boolean {
    return this.ownedForm
      .fields()
      .some(
        (field) =>
          field.source === 'entered' ||
          field.source === 'cleared' ||
          field.changed,
      );
  }

  /** Заполненные шаги маршрута и всего шагов — «заполнено k из n». */
  progress(): { filled: number; total: number } {
    const route = this.ownedForm.route();
    return {
      filled: route.steps.filter((step) => step.state === 'filled').length,
      total: route.total,
    };
  }

  /** Текст текущему полю; на итоге — подсказка отправить. */
  answer(text: string): WizardMove {
    const cursor = this.cursor();
    if (cursor.kind !== 'field') return Wizard.refused(WIZARD_TEXTS.sendHint);
    const entry = new WizardAnswer(this.ownedForm).apply(cursor.name, text);
    if (entry.kind === 'unclear') return UNCLEAR;
    return this.accepted(cursor.name);
  }

  /**
   * Нажатый вариант поля: у набора — добавить или снять (значение приводит
   * ядро, набор не двигает курсор), у одиночного выбора — значение и вперёд.
   * Невыбранный вариант при набранном пределе — отказ причиной ядра; вариант
   * вне нынешних вариантов поля (ссылка до перечитывания) — отказ, форма,
   * курсор и замечания не меняются.
   */
  choose(field: string, value: string | number | boolean): WizardMove {
    const formField = this.fieldOf(field);
    if (!Wizard.knownChoice(formField, value)) {
      return Wizard.refused(WIZARD_TEXTS.gone);
    }
    if (formField.kind === 'choices') {
      const blocked = new WizardGate(this.ownedForm).choose(field, value);
      if (blocked !== undefined) return Wizard.refused(blocked);
      this.ownedForm.toggle(field, value);
      return MOVED;
    }
    this.ownedForm.enter(field, value);
    return this.accepted(field);
  }

  /** Значение есть среди нынешних вариантов поля; у поля без вариантов — да. */
  private static knownChoice(field: FormField, value: unknown): boolean {
    if (field.choices === undefined) return true;
    return field.choices.some((choice) => choice.value === value);
  }

  /** «След.»: ворота поля, затем следующее видимое, с последнего — итог. */
  next(): WizardMove {
    const cursor = this.cursor();
    if (cursor.kind !== 'field') return Wizard.refused(WIZARD_TEXTS.sendHint);
    const blocked = new WizardGate(this.ownedForm).next(cursor.name);
    if (blocked !== undefined) return Wizard.refused(blocked);
    return this.forward();
  }

  /** «◀️ Пред.»: предыдущее видимое, с итога — последнее поле. */
  prev(): WizardMove {
    const route = new WizardRoute(this.ownedForm);
    const cursor = this.cursor();
    const before =
      cursor.kind === 'field' ? route.before(cursor.name) : route.last();
    if (before === undefined) return Wizard.refused(WIZARD_TEXTS.first);
    return this.moveTo({ kind: 'field', name: before });
  }

  /**
   * Курсор на поле или итог без хода человека: показ шага после отказа сервера
   * и в предпросмотре сообщений. Страница вариантов сбрасывается.
   */
  at(cursor: WizardCursor): WizardMove {
    return this.moveTo(cursor);
  }

  /** «Очистить»: значение снято, курсор на месте; отказ ядра — причиной. */
  clear(): WizardMove {
    const cursor = this.cursor();
    if (cursor.kind !== 'field') return Wizard.refused(WIZARD_TEXTS.sendHint);
    const cleared = this.ownedForm.clear(cursor.name);
    return cleared.ok ? MOVED : Wizard.refused(cleared.reason);
  }

  /** Страница вариантов текущего поля. */
  page(n: number): WizardMove {
    this.pageState = n;
    return MOVED;
  }

  /**
   * «✅ Отправить»: значение ядра как есть; не готова — причина готовности и
   * курсор на первое поле первой причины.
   */
  submit(): Result<FormSubmission, WizardRefusal> {
    const submitted = this.ownedForm.submit();
    if (submitted.ok) return submitted;
    const readiness = this.ownedForm.readiness();
    const [first] = readiness.reasons;
    if (
      first !== undefined &&
      first.kind !== 'unchanged' &&
      first.field !== undefined
    ) {
      this.moveTo({ kind: 'field', name: first.field });
    }
    return err({ reason: readiness.reason() ?? FORM_TEXTS.issue });
  }

  /** Отказ сервера: замечание ложится на форму, курсор — на первое поле замечания. */
  reject(rejection: FormRejection): void {
    this.ownedForm.reject(rejection);
    const issue = this.ownedForm
      .route()
      .steps.find((step) => step.state === 'issue');
    this.moveTo(
      issue === undefined
        ? { kind: 'summary' }
        : { kind: 'field', name: issue.name },
    );
  }

  /** Сохраняемое состояние: данные мастера, форма, курсор и страница. */
  toJSON(): WizardJson {
    return {
      serial: this.serialValue,
      screen: this.screenValue,
      address: this.addressValue,
      target: this.targetValue,
      form: this.ownedForm.toJSON(),
      cursor: this.cursor(),
      page: this.pageState,
    };
  }

  /**
   * Принятый ответ: набор меняется на месте, у прочих видов замечание держит
   * курсор, иначе — вперёд по маршруту.
   */
  private accepted(name: string): WizardMove {
    const field = this.fieldOf(name);
    if (field.kind === 'choices') return MOVED;
    const [issue] = field.issues;
    if (issue !== undefined) return Wizard.refused(issue);
    return this.forward();
  }

  /** Вперёд по маршруту: следующее видимое, дальше — итог; единственное поле — отправка. */
  private forward(): WizardMove {
    const route = new WizardRoute(this.ownedForm);
    const cursor = this.cursor();
    const next = cursor.kind === 'field' ? route.after(cursor.name) : undefined;
    if (next !== undefined) return this.moveTo({ kind: 'field', name: next });
    return route.steps().length === 1 ? SEND : this.moveTo({ kind: 'summary' });
  }

  /** Курсор на новое место: страница вариантов сбрасывается. */
  private moveTo(cursor: WizardCursor): WizardMove {
    this.cursorState = cursor;
    this.pageState = 0;
    return MOVED;
  }

  /** Поле формы по имени; нет поля — дефект вызова. */
  private fieldOf(name: string): FormField {
    const field = this.ownedForm.fields().find((item) => item.name === name);
    if (field === undefined) throw new Error(`Мастер: нет поля ${name}`);
    return field;
  }

  /** Отказ хода с причиной. */
  private static refused(reason: string): WizardMove {
    return { kind: 'refused', reason };
  }
}
