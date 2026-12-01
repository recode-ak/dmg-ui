import { err, ok, type Result } from 'dmg-core';
import * as v from 'valibot';
import type { InputSchema } from '../manifest/screen-def.types';
import { FieldDate } from '../schema/field-date';
import { FieldDescription } from '../schema/field-description';
import { FIELD_KINDS } from '../schema/field-description.const';
import { FieldInput } from '../schema/field-input';
import type { FieldIssue } from '../schema/schema-check.types';
import type { Place } from '../screen/action-context.types';
import { ActionInput } from '../screen/action-input';
import type { ActionField } from '../screen/action-input.types';
import { CodeDefect } from '../screen/code-defect';
import { FormReadiness } from './form-readiness';
import { FormSummary } from './form-summary';
import { FORM_JSON_VERSION } from './input-form.const';
import type {
  FormBlock,
  FormBlocked,
  FormField,
  FormJson,
  FormJsonError,
  FormJsonSpec,
  FormRebaseSpec,
  FormRejection,
  FormSpec,
  FormState,
  FormSubmission,
  FormValue,
  FormValueSource,
  SummaryRow,
} from './input-form.types';

/** Форматы даты, которые ядро разбирает и показывает (`FieldFormat`). */
const FIELD_FORMATS = ['date', 'datetime', 'timestamp'] as const;

/**
 * Поле `FormJson`: описание поля входа и то, что к нему добавил код экрана.
 * Схема написана руками: valibot-схемы у `ActionField` нет (поле собирает
 * `FieldDescription`), а у пакета канала свой формат снимка.
 */
const FORM_FIELD = v.object({
  name: v.string(),
  label: v.string(),
  kind: v.picklist(FIELD_KINDS),
  optional: v.boolean(),
  hint: v.optional(v.string()),
  example: v.optional(v.union([v.string(), v.number(), v.boolean()])),
  limits: v.optional(
    v.object({
      min: v.optional(v.number()),
      max: v.optional(v.number()),
      integer: v.optional(v.boolean()),
      minLength: v.optional(v.number()),
      maxLength: v.optional(v.number()),
    }),
  ),
  choices: v.optional(
    v.array(
      v.object({
        value: v.union([v.string(), v.number(), v.boolean()]),
        label: v.string(),
      }),
    ),
  ),
  initial: v.optional(v.union([v.string(), v.number(), v.boolean()])),
  secret: v.optional(v.literal(true)),
  format: v.optional(v.picklist(FIELD_FORMATS)),
  assigned: v.optional(v.literal(true)),
});

/**
 * Черновик формы: своя версия формата; незнакомые ключи `v.object`
 * отбрасывает — черновик старше или новее читается тем, что понял.
 */
const FORM_JSON = v.object({
  form: v.literal(FORM_JSON_VERSION),
  requestId: v.string(),
  editing: v.optional(v.object({ version: v.optional(v.number()) })),
  fields: v.array(FORM_FIELD),
  values: v.record(v.string(), v.union([v.string(), v.number(), v.boolean()])),
  entered: v.array(v.string()),
  issues: v.array(
    v.object({
      field: v.optional(v.string()),
      text: v.string(),
    }),
  ),
});

/**
 * Форма ввода действия: поля вида действия, ввод строкой, готовность, итог,
 * отправка и отказы сервера. Одна мутируемая оболочка над неизменяемым
 * `FormState`: каждая операция заменяет состояние целиком, а `fields()`,
 * `readiness()` и `summary()` — чистые выводы из него. Значение секрета живёт
 * только в памяти экземпляра и не попадает ни в состояние, ни в `toJSON()`.
 * @see docs/decisions.md D-UI-135
 */
export class InputForm {
  private readonly input: ActionInput;
  private readonly requestIds: () => string;
  private readonly timeZone: string | undefined;
  private state: FormState;
  /** Введённые секреты: в `FormState` их нет. */
  private readonly secrets = new Map<string, FormValue>();
  /** Замечания межполевой проверки последнего состояния: кэш на пару. */
  private cross:
    | { readonly state: FormState; readonly issues: readonly FieldIssue[] }
    | undefined;

  private constructor(
    input: ActionInput,
    requestIds: () => string,
    timeZone: string | undefined,
    state: FormState,
  ) {
    this.input = input;
    this.requestIds = requestIds;
    this.timeZone = timeZone;
    this.state = state;
  }

  /**
   * Форма по полям вида действия; `input` — та же схема, что у действия, или
   * готовый `ActionInput`. Ключ черновика берётся у генератора сразу.
   */
  static of(input: ActionInput | InputSchema, spec: FormSpec): InputForm {
    const requestIds = spec.requestIds ?? (() => crypto.randomUUID());
    return new InputForm(
      InputForm.actionInput(input),
      requestIds,
      spec.timeZone,
      InputForm.initialState(spec.fields, spec.editing, requestIds()),
    );
  }

  /**
   * Форма из сохранённого черновика: значение секрета не переживает
   * сохранение, поэтому после возобновления секрет снова пуст.
   */
  static fromJson(
    json: unknown,
    input: ActionInput | InputSchema,
    spec: FormJsonSpec = {},
  ): Result<InputForm, FormJsonError> {
    const state = InputForm.stateOf(json);
    if (!state.ok) return state;
    return ok(
      new InputForm(
        InputForm.actionInput(input),
        spec.requestIds ?? (() => crypto.randomUUID()),
        spec.timeZone,
        state.value,
      ),
    );
  }

  /** Поля формы: описание, значение, источник, изменение и замечания. */
  fields(): readonly FormField[] {
    const cross = this.crossIssues();
    return this.state.fields.map((field) => this.field(field, cross));
  }

  /**
   * Ввод человека: строка приводится по виду поля (число, дата, вариант),
   * иначе остаётся строкой; значение проверяется схемой поля, замечание
   * ложится на поле, а само значение не теряется. Пустой ввод секрета —
   * «оставить как есть»: это `clear`, а не ввод.
   */
  enter(name: string, raw: string | number | boolean): void {
    const field = this.fieldNamed(name);
    if (FieldDescription.secret(field) && raw === '') {
      this.clear(name);
      return;
    }
    const value = InputForm.inputValue(field, raw, this.timeZone);
    const added = this.issueOf(field, value);
    const issues = InputForm.keptIssues(this.state.issues, name);
    if (FieldDescription.secret(field)) {
      this.secrets.set(name, value);
      this.state = {
        ...this.state,
        issues: added === undefined ? issues : [...issues, added],
      };
      return;
    }
    this.state = {
      ...this.state,
      values: { ...this.state.values, [name]: value },
      entered: this.state.entered.includes(name)
        ? this.state.entered
        : [...this.state.entered, name],
      issues: added === undefined ? issues : [...issues, added],
    };
  }

  /** Очистить поле: значения нет, обязательное снова требуется. */
  clear(name: string): void {
    const field = this.fieldNamed(name);
    if (FieldDescription.secret(field)) {
      this.secrets.delete(name);
    }
    this.state = {
      ...InputForm.unentered(this.state, name),
      values: InputForm.without(this.state.values, name),
    };
  }

  /** Вернуть начальное значение поля; у секрета и у поля без начального — ничего. */
  restore(name: string): void {
    const field = this.fieldNamed(name);
    if (FieldDescription.secret(field)) {
      this.clear(name);
      return;
    }
    const initial = InputForm.asValue(field.initial);
    if (initial === undefined) {
      this.state = {
        ...this.state,
        issues: InputForm.keptIssues(this.state.issues),
      };
      return;
    }
    this.state = {
      ...InputForm.unentered(this.state, name),
      values: { ...this.state.values, [name]: initial },
    };
  }

  /** Всё как в начале черновика: значения, источники, замечания, новый `requestId`. */
  reset(): void {
    this.secrets.clear();
    this.state = InputForm.initialState(
      this.state.fields,
      this.state.editing,
      this.requestIds(),
    );
  }

  /** Готовность к отправке: данные причин и текст первой. */
  readiness(): FormReadiness {
    return FormReadiness.of(
      this.fields(),
      [...this.state.issues, ...this.crossIssues()],
      this.state.editing !== undefined,
    );
  }

  /** Строки итога в порядке полей; место — язык и зона дат. */
  summary(place: Place): readonly SummaryRow[] {
    return FormSummary.of(this.fields()).rows(place);
  }

  /**
   * Отправка: сначала готовность, затем та же проверка схемы, что у сервера.
   * Замечание на всю форму отправку не держит: оно снимается этой попыткой.
   * Замечания схемы ложатся на поля и остаются в форме.
   */
  submit(): Result<FormSubmission, FormBlocked> {
    this.state = {
      ...this.state,
      issues: InputForm.keptIssues(this.state.issues),
    };
    const readiness = this.readiness();
    if (!readiness.ready) return err({ reasons: readiness.reasons });
    const checked = this.input.check(
      InputForm.rawInput(this.state, this.secrets),
    );
    if (!checked.ok) {
      this.reject(checked.error);
      return err({ reasons: InputForm.blocksOf(checked.error.issues) });
    }
    const { requestId, editing } = this.state;
    return ok({
      input: checked.value,
      requestId,
      ...(editing?.version === undefined
        ? {}
        : { expectedVersion: editing.version }),
    });
  }

  /**
   * Отказ сервера: замечание ложится на поле, если поле есть у формы; иначе —
   * на форму. Отказ действия с полем приходит из `Refusal.field`.
   * Замечание, совпадающее с живым межполевым, не хранится: его держит пересчёт.
   */
  reject(rejection: FormRejection): void {
    const issues: readonly FieldIssue[] =
      'issues' in rejection
        ? rejection.issues
        : [
            {
              ...(rejection.refusal.field === undefined
                ? {}
                : { field: rejection.refusal.field }),
              text: rejection.refusal.text,
            },
          ];
    const names = new Set(this.state.fields.map((field) => field.name));
    const laid = issues.map(({ field, text }) =>
      field !== undefined && names.has(field) ? { field, text } : { text },
    );
    const cross = this.crossIssues();
    const added = laid.filter(
      (issue) =>
        !this.state.issues.some((known) => InputForm.sameIssue(known, issue)) &&
        !cross.some((known) => InputForm.sameIssue(known, issue)),
    );
    this.state = {
      ...this.state,
      issues: [...this.state.issues, ...added],
    };
  }

  /**
   * Новые поля после конфликта версий: нетронутые берут свежие начальные,
   * введённое остаётся, ключ черновика прежний. `editing` без значения —
   * режим не меняется. Замечание на всю форму снимается: данные обновились.
   */
  rebase(spec: FormRebaseSpec): void {
    const values: Record<string, FormValue> = {};
    for (const field of spec.fields) {
      if (FieldDescription.secret(field)) continue;
      const kept = this.state.entered.includes(field.name)
        ? this.state.values[field.name]
        : InputForm.asValue(field.initial);
      if (kept !== undefined) values[field.name] = kept;
    }
    this.state = {
      ...this.state,
      fields: spec.fields.map((field) => InputForm.withoutSecret(field)),
      values,
      issues: InputForm.keptIssues(this.state.issues),
      ...(spec.editing === undefined ? {} : { editing: spec.editing }),
    };
  }

  /** Сохраняемое состояние: без значения секрета и без его `initial`. */
  toJSON(): FormJson {
    const { requestId, fields, values, entered, issues, editing } = this.state;
    return {
      form: FORM_JSON_VERSION,
      requestId,
      ...(editing === undefined ? {} : { editing }),
      fields: fields.map((field) => InputForm.withoutSecret(field)),
      values: { ...values },
      entered,
      issues: issues.map(({ field, text }) =>
        field === undefined ? { text } : { field, text },
      ),
    };
  }

  /** Поле с выведенными из состояния значениями; `initial` секрета нет. */
  private field(field: ActionField, cross: readonly FieldIssue[]): FormField {
    const shown = InputForm.withoutSecret(field);
    return {
      ...shown,
      value: FieldDescription.secret(shown)
        ? undefined
        : this.state.values[shown.name],
      source: this.source(shown),
      changed: this.changed(shown),
      assigned: this.assigned(shown),
      issues: [...this.state.issues, ...cross]
        .filter((issue) => issue.field === shown.name)
        .map((issue) => issue.text),
    };
  }

  /** Откуда значение: секрет назван введённым, если он есть в памяти. */
  private source(field: ActionField): FormValueSource {
    if (FieldDescription.secret(field)) {
      return this.secrets.has(field.name) ? 'entered' : 'empty';
    }
    if (this.state.entered.includes(field.name)) return 'entered';
    return this.state.values[field.name] === undefined ? 'empty' : 'initial';
  }

  /** Значение отличается от начального; в создании — никогда. */
  private changed(field: ActionField): boolean {
    if (this.state.editing === undefined) return false;
    if (FieldDescription.secret(field)) return this.secrets.has(field.name);
    return this.state.values[field.name] !== InputForm.asValue(field.initial);
  }

  /** Секрет задан на сервере или введён сейчас; у прочих полей — нет. */
  private assigned(field: ActionField): boolean {
    if (!FieldDescription.secret(field)) return false;
    return field.assigned === true || this.secrets.has(field.name);
  }

  /** Опрос одного поля — тот же код, что у сервера, с текстом схемы. */
  private issueOf(
    field: ActionField,
    value: FormValue,
  ): FieldIssue | undefined {
    const checked = this.input.checkFields({ [field.name]: value });
    return checked.ok ? undefined : checked.error.issues[0];
  }

  /**
   * Замечания межполевой проверки входа (Р-8): считаются из текущих значений,
   * а не хранятся в состоянии, и в `toJSON()` не идут. Межполевое замечание —
   * то, что досталось полю формы, которое заполнено, само по себе схеме
   * подходит и которого ещё нет в состоянии (его записало поле или отказ
   * сервера). Хранить его нельзя: valibot называет поле-адресата проверки, но
   * не её участников — снять замечание правкой любого из них можно только
   * пересчётом. Состояние неизменяемо, поэтому кэш — одна пара «состояние →
   * замечания»: правка даёт новую ссылку и новый расчёт.
   */
  private crossIssues(): readonly FieldIssue[] {
    if (this.cross?.state === this.state) return this.cross.issues;
    const issues = this.crossFound();
    this.cross = { state: this.state, issues };
    return issues;
  }

  /** Замечания полной проверки входа, которые форма относит к межполевым. */
  private crossFound(): readonly FieldIssue[] {
    const checked = this.input.check(
      InputForm.rawInput(this.state, this.secrets),
    );
    if (checked.ok) return [];
    const found: FieldIssue[] = [];
    for (const issue of checked.error.issues) {
      if (!this.isCross(issue)) continue;
      if (found.some((known) => InputForm.sameIssue(known, issue))) continue;
      found.push(issue);
    }
    return found;
  }

  /**
   * Замечание межполевое: поле есть у формы, заполнено (значение или введённый
   * секрет), своей проверкой чисто, и такого же замечания нет в состоянии.
   */
  private isCross(issue: FieldIssue): boolean {
    const name = issue.field;
    if (name === undefined) return false;
    const field = this.state.fields.find((item) => item.name === name);
    if (field === undefined) return false;
    const value = FieldDescription.secret(field)
      ? this.secrets.get(name)
      : this.state.values[name];
    if (value === undefined || value === '') return false;
    if (this.issueOf(field, value) !== undefined) return false;
    return !this.state.issues.some((known) =>
      InputForm.sameIssue(known, issue),
    );
  }

  /** То же замечание: то же поле и тот же текст. */
  private static sameIssue(left: FieldIssue, right: FieldIssue): boolean {
    return left.field === right.field && left.text === right.text;
  }

  /** Поле манифеста по имени; нет поля — ошибка кода канала. */
  private fieldNamed(name: string): ActionField {
    const field = this.state.fields.find((item) => item.name === name);
    if (field === undefined) throw new CodeDefect(`Форма: нет поля ${name}`);
    return field;
  }

  /** Состояние черновика без значений человека — начало ввода. */
  private static initialState(
    source: readonly ActionField[],
    editing: FormState['editing'],
    requestId: string,
  ): FormState {
    const fields = source.map((field) => InputForm.withoutSecret(field));
    const values: Record<string, FormValue> = {};
    for (const field of fields) {
      const initial = InputForm.asValue(field.initial);
      if (initial !== undefined) values[field.name] = initial;
    }
    return { requestId, fields, values, entered: [], issues: [], editing };
  }

  /** Готовое состояние из разобранного `FormJson`. */
  private static stateOf(json: unknown): Result<FormState, FormJsonError> {
    const parsed = v.safeParse(FORM_JSON, json);
    if (!parsed.success) {
      return err({ reason: `черновик не формата ${FORM_JSON_VERSION}` });
    }
    const { requestId, editing, fields, values, entered, issues } =
      parsed.output;
    const shown = fields.map((field) => InputForm.withoutSecret(field));
    const secrets = shown.filter((field) => FieldDescription.secret(field));
    const hidden = new Set(secrets.map((field) => field.name));
    return ok({
      requestId,
      editing,
      fields: shown,
      values: InputForm.withoutNames(values, hidden),
      entered: entered.filter((name) => !hidden.has(name)),
      issues,
    });
  }

  /** Записи без ключей из `names`. */
  private static withoutNames(
    values: Readonly<Record<string, FormValue>>,
    names: ReadonlySet<string>,
  ): Readonly<Record<string, FormValue>> {
    const out: Record<string, FormValue> = {};
    for (const [key, value] of Object.entries(values)) {
      if (!names.has(key)) out[key] = value;
    }
    return out;
  }

  /** Вход действия по полям формы: пустые не входят, секрет — если введён. */
  private static rawInput(
    state: FormState,
    secrets: ReadonlyMap<string, FormValue>,
  ): Record<string, FormValue> {
    const raw: Record<string, FormValue> = {};
    for (const field of state.fields) {
      if (FieldDescription.secret(field)) {
        const secret = secrets.get(field.name);
        if (secret !== undefined) raw[field.name] = secret;
        continue;
      }
      const value = state.values[field.name];
      if (value === undefined || value === '') continue;
      raw[field.name] = value;
    }
    return raw;
  }

  /** Замечания схемы как причины отказа отправки. */
  private static blocksOf(issues: readonly FieldIssue[]): readonly FormBlock[] {
    return issues.map(({ field, text }) =>
      field === undefined
        ? { kind: 'issue', text }
        : { kind: 'issue', field, text },
    );
  }

  /** Поле без начального значения секрета: значение секрета в форму не входит. */
  private static withoutSecret(field: ActionField): ActionField {
    if (!FieldDescription.secret(field) || field.initial === undefined) {
      return field;
    }
    const { initial: _initial, ...rest } = field;
    return rest;
  }

  /** Схема или готовый вход — всегда `ActionInput`. */
  private static actionInput(input: ActionInput | InputSchema): ActionInput {
    return input instanceof ActionInput ? input : new ActionInput(input);
  }

  /** Скалярное значение или `undefined`: объекты в значение поля не входят. */
  private static asValue(value: unknown): FormValue | undefined {
    return typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
      ? value
      : undefined;
  }

  /** Строка человека в значение поля по виду: число, дата, вариант. */
  private static inputValue(
    field: ActionField,
    raw: string | number | boolean,
    zone: string | undefined,
  ): FormValue {
    if (field.kind === 'number') {
      return typeof raw === 'number'
        ? raw
        : new FieldInput(field).value(String(raw));
    }
    if (field.kind === 'date' && field.format !== undefined) {
      return FieldDate.of(field.format, zone).parse(String(raw));
    }
    if (field.choices !== undefined && typeof raw === 'string') {
      const choice =
        field.choices.find((item) => String(item.value) === raw) ??
        field.choices.find((item) => item.label === raw);
      if (choice !== undefined) return choice.value;
    }
    return raw;
  }

  /**
   * Замечания, которые переживают правку: замечания формы снимаются всегда,
   * замечание поля `name` — вместе с его правкой.
   */
  private static keptIssues(
    issues: readonly FieldIssue[],
    name?: string,
  ): readonly FieldIssue[] {
    return issues.filter(
      (issue) => issue.field !== undefined && issue.field !== name,
    );
  }

  /** Состояние с снятым замечанием поля. */
  private static unentered(state: FormState, name: string): FormState {
    return {
      ...state,
      entered: state.entered.filter((item) => item !== name),
      issues: InputForm.keptIssues(state.issues, name),
    };
  }

  /** Записи без ключа `name`. */
  private static without(
    values: Readonly<Record<string, FormValue>>,
    name: string,
  ): Readonly<Record<string, FormValue>> {
    const out: Record<string, FormValue> = {};
    for (const [key, value] of Object.entries(values)) {
      if (key !== name) out[key] = value;
    }
    return out;
  }
}
