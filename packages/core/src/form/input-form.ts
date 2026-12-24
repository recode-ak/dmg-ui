import { err, IssueText, ok, type Result } from 'dmg-core';
import * as v from 'valibot';
import type { InputSchema } from '../manifest/screen-def.types';
import { FieldDate } from '../schema/field-date';
import { FieldDescription } from '../schema/field-description';
import { FieldInput } from '../schema/field-input';
import { FieldVisibility } from '../schema/field-visibility';
import type { FieldIssue } from '../schema/schema-check.types';
import type { Place } from '../screen/action-context.types';
import { ActionInput } from '../screen/action-input';
import type { ActionField } from '../screen/action-input.types';
import { CodeDefect } from '../screen/code-defect';
import type { FieldBinding } from './field-binding.types';
import { FieldBindings } from './field-bindings';
import { FormObserver } from './form-observer';
import { FormReadiness } from './form-readiness';
import { FormRoute } from './form-route';
import type { FormSnapshot, FormSnapshotParts } from './form-snapshot.types';
import { FormSummary } from './form-summary';
import { FORM_JSON, FORM_JSON_VERSION, FORM_TEXTS } from './input-form.const';
import type {
  FormBlock,
  FormBlocked,
  FormClearResult,
  FormField,
  FormFieldJson,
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

/** День по образцу формы «ДД.ММ.ГГГГ». */
const DAY_TEXT = /^\d{2}\.\d{2}\.\d{4}$/;

/**
 * Слова ядра о дне не того вида — у `v.isoDate()` и `F.day` без своего текста.
 * Берутся у ядра, а не переписываются сюда: сменит формулировку — замена в
 * `dayIssue` не отстанет.
 */
const CORE_DAY_KIND = ((): string | undefined => {
  const schema = v.pipe(v.string(), v.isoDate());
  const issue = v.safeParse(schema, '?').issues?.[0];
  return issue === undefined ? undefined : IssueText.of(schema, issue);
})();

/**
 * Форма ввода действия: поля вида действия, ввод строкой, готовность, итог,
 * отправка и отказы сервера. Одна мутируемая оболочка над неизменяемым
 * `FormState`: каждая операция заменяет состояние целиком, а `fields()`,
 * `readiness()`, `summary()` и `route()` — чистые выводы из него. Значение
 * секрета живёт только в памяти экземпляра и не попадает ни в состояние, ни в
 * `toJSON()`. Поле с условием `fieldWhen` скрыто, пока оно не выполнено:
 * скрытое не требуется, не показывается и не уходит во вход.
 * @see docs/decisions.md D-UI-135
 */
export class InputForm {
  private readonly input: ActionInput;
  private readonly requestIds: () => string;
  private readonly timeZone: string | undefined;
  /** Состояние формы: каждая его замена — новое поколение для наблюдателя. */
  private current: FormState;
  private readonly observer: FormObserver;
  private readonly bindings: FieldBindings;
  /** Введённые секреты: в `FormState` их нет. */
  private readonly secrets = new Map<string, FormValue>();
  /** Замечания межполевой проверки последнего состояния: кэш на пару. */
  private cross:
    | { readonly state: FormState; readonly issues: readonly FieldIssue[] }
    | undefined;
  /** Видимые имена последнего состояния: тот же кэш, что у `cross`. */
  private visible:
    | { readonly state: FormState; readonly names: ReadonlySet<string> }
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
    this.current = state;
    this.observer = new FormObserver(() => this.snapshotParts());
    this.bindings = new FieldBindings(this, this.observer, timeZone);
  }

  private get state(): FormState {
    return this.current;
  }

  /** Единственная точка, где наблюдатель узнаёт об изменении формы. */
  private set state(next: FormState) {
    this.current = next;
    this.observer.changed();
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

  /**
   * Поля формы: описание, значение, источник, изменение, видимость, очистка и
   * замечания. Замечания скрытого поля пусты: их держит состояние и покажет
   * возврат видимости.
   */
  fields(): readonly FormField[] {
    const visible = this.visibleNames();
    const issues = InputForm.issuesByName([
      ...this.state.issues,
      ...this.crossIssues(),
    ]);
    return this.state.fields.map((field) =>
      this.toFormField(field, issues, visible.has(field.name)),
    );
  }

  /** Поле формы по имени — со значением и выведенными из него признаками; нет поля — `CodeDefect`. */
  field(name: string): FormField {
    const field = this.fields().find((item) => item.name === name);
    if (field === undefined) throw new CodeDefect(`Форма: нет поля ${name}`);
    return field;
  }

  /**
   * Подписка на снимок: слушатель зовётся сразу текущим снимком и после
   * каждого изменения формы; ответ — отписка, повторная отписка тишина.
   * Менять форму из слушателя нельзя — поведение не определено.
   */
  subscribe(listener: (snapshot: FormSnapshot) => void): () => void {
    return this.observer.subscribe(listener);
  }

  /** Снимок формы: та же ссылка, пока форма не менялась; считается по запросу. */
  snapshot(): FormSnapshot {
    return this.observer.snapshot();
  }

  /** Привязка поля к вводу; нет поля — `CodeDefect`, как у `field()`. */
  bind(name: string): FieldBinding {
    return this.bindings.binding(name);
  }

  /**
   * Человек ушёл с поля: замечания тронутого видимого поля раскрываются.
   * Нетронутое и скрытое не раскрывается; повтор ничего не меняет.
   */
  leave(name: string): void {
    const field = this.field(name);
    if (!field.visible) return;
    if (field.source !== 'entered' && field.source !== 'cleared') return;
    this.observer.reveal([name]);
  }

  /** Тексты замечаний по именам полей за один проход: порядок замечаний прежний. */
  private static issuesByName(
    issues: readonly FieldIssue[],
  ): ReadonlyMap<string, readonly string[]> {
    const byName = new Map<string, string[]>();
    for (const issue of issues) {
      if (issue.field === undefined) continue;
      const texts = byName.get(issue.field);
      if (texts === undefined) byName.set(issue.field, [issue.text]);
      else texts.push(issue.text);
    }
    return byName;
  }

  /**
   * Ввод человека: строка приводится по виду поля (число, дата, вариант),
   * набор — к порядку вариантов, иначе остаётся строкой; значение проверяется
   * схемой поля, замечание ложится на поле, а само значение не теряется.
   * Пустой ввод секрета — «оставить как есть»: это `clear`, а не ввод.
   * Набор принимает только поле `choices`: массив у прочих видов — ошибка
   * кода канала, а не склейка через пробел. Пустая строка у `choices` —
   * пустой набор, то есть «значения нет».
   */
  enter(
    name: string,
    raw: string | number | boolean | readonly string[],
  ): void {
    const field = this.fieldNamed(name);
    if (FieldDescription.secret(field) && raw === '') {
      this.clear(name);
      return;
    }
    if (Array.isArray(raw) && field.kind !== 'choices') {
      throw new CodeDefect(`Форма: поле ${name} — не множественный выбор`);
    }
    if (field.kind === 'choices' && !FieldDescription.secret(field)) {
      const items = Array.isArray(raw) ? raw : raw === '' ? [] : [raw];
      this.storeSet(
        field,
        InputForm.ordered(
          field,
          items.map((item) => InputForm.choiceOf(field, item)),
        ),
      );
      return;
    }
    const value = InputForm.inputValue(field, raw, this.timeZone);
    const added = this.issueOf(field, value);
    const issues = InputForm.keptIssues(this.state.issues, name);
    if (FieldDescription.secret(field)) {
      if (value !== undefined) this.secrets.set(name, value);
      else this.secrets.delete(name);
      this.state = {
        ...this.state,
        reenter: InputForm.withoutName(this.state.reenter, name),
        issues: added === undefined ? issues : [...issues, added],
      };
      return;
    }
    this.state = {
      ...this.state,
      values: InputForm.withValue(this.state.values, name, value),
      entered: InputForm.enteredWith(this.state.entered, name),
      cleared: InputForm.withoutName(this.state.cleared, name),
      issues: added === undefined ? issues : [...issues, added],
    };
  }

  /**
   * Добавить или снять вариант множественного выбора; порядок набора —
   * порядок вариантов. Сверх предела вариант добавляется, замечание даёт
   * схема. Неизвестный вариант — как `enter`: замечание поля.
   */
  toggle(name: string, value: string | number | boolean): void {
    const field = this.fieldNamed(name);
    if (field.kind !== 'choices') {
      throw new CodeDefect(`Форма: поле ${name} — не множественный выбор`);
    }
    const current = InputForm.setOf(this.state.values[name]);
    const chosen = InputForm.choiceOf(field, value);
    const next = current.includes(chosen)
      ? current.filter((item) => item !== chosen)
      : [...current, chosen];
    this.storeSet(field, InputForm.ordered(field, next));
  }

  /**
   * Причина, по которой вариант набора не добавить: невыбранный при набранном
   * пределе (`limits.maxLength`). Снять выбранный можно всегда — даже когда
   * набор сверх предела. У поля не набора предел не действует — `undefined`.
   */
  toggleBlock(
    name: string,
    value: string | number | boolean,
  ): string | undefined {
    const field = this.fieldNamed(name);
    if (field.kind !== 'choices') return undefined;
    const chosen = InputForm.setOf(this.state.values[name]);
    if (chosen.includes(InputForm.choiceOf(field, value))) return undefined;
    const max = field.limits?.maxLength;
    return max !== undefined && chosen.length >= max
      ? FORM_TEXTS.many(max)
      : undefined;
  }

  /**
   * Очистить поле: значения нет, обязательное снова требуется. В правке у
   * необязательного поля с начальным значением: поле с `null` в схеме —
   * во вход уходит `null` и источник `cleared`; поле без `null` — отказ, форма
   * не меняется. Поле, требуемое при видимости (условное без
   * `{ optional: true }`), очищается как обязательное: значения нет, а
   * готовность держит `required`. В остальных случаях — как в создании.
   */
  clear(name: string): FormClearResult {
    const field = this.fieldNamed(name);
    if (InputForm.refusesClear(field, this.state.editing !== undefined)) {
      return { ok: false, reason: FORM_TEXTS.clearRefused };
    }
    if (FieldDescription.secret(field)) {
      this.secrets.delete(name);
    }
    const toNull = InputForm.clearsToNull(
      field,
      this.state.editing !== undefined,
    );
    this.state = {
      ...InputForm.unentered(this.state, name),
      reenter: InputForm.withoutName(this.state.reenter, name),
      values: InputForm.without(this.state.values, name),
      cleared: toNull
        ? InputForm.enteredWith(this.state.cleared, name)
        : InputForm.withoutName(this.state.cleared, name),
    };
    return { ok: true };
  }

  /** Вернуть начальное значение поля; у секрета и у поля без начального — ничего. */
  restore(name: string): void {
    const field = this.fieldNamed(name);
    if (FieldDescription.secret(field)) {
      this.clear(name);
      return;
    }
    const initial = InputForm.asValue(field.initial);
    const cleared = InputForm.withoutName(this.state.cleared, name);
    if (initial === undefined) {
      this.state = {
        ...this.state,
        issues: InputForm.keptIssues(this.state.issues),
        cleared,
      };
      return;
    }
    this.state = {
      ...InputForm.unentered(this.state, name),
      values: { ...this.state.values, [name]: initial },
      cleared,
    };
  }

  /** Всё как в начале черновика: значения, источники, замечания, новый `requestId`. */
  reset(): void {
    this.secrets.clear();
    this.observer.forgetShown();
    this.state = InputForm.initialState(
      this.state.fields,
      this.state.editing,
      this.requestIds(),
    );
  }

  /** Правка ли это: форма начата над записью (`editing`), а не создание. */
  isEditing(): boolean {
    return this.state.editing !== undefined;
  }

  /** Готовность к отправке: данные причин и текст первой. */
  readiness(): FormReadiness {
    const visible = this.visibleNames();
    const fields = this.fields().filter((field) => field.visible);
    const issues = [...this.state.issues, ...this.crossIssues()].filter(
      (issue) => issue.field === undefined || visible.has(issue.field),
    );
    const missing = new Set(this.visibility().missing(this.conditions()));
    const reenter = new Set(
      this.state.reenter.filter((name) => visible.has(name)),
    );
    return FormReadiness.of(
      fields,
      issues,
      this.state.editing !== undefined,
      missing,
      reenter,
    );
  }

  /** Строки итога по видимым полям; место — язык и зона дат. */
  summary(place: Place): readonly SummaryRow[] {
    return FormSummary.of(this.fields().filter((field) => field.visible)).rows(
      place,
    );
  }

  /**
   * Значение одного поля — тем же текстом, что строка итога; значения нет —
   * `undefined`.
   */
  valueText(name: string, place: Place): string | undefined {
    return FormSummary.valueOf(this.field(name), place);
  }

  /**
   * Почему с поля нельзя идти дальше: текст причины или `undefined`. Порядок:
   * скрытое не держит; пустое требуемое — текст готовности; набор вне
   * пределов — словами ядра; затем замечание поля.
   */
  blockOf(name: string): string | undefined {
    const field = this.field(name);
    if (!field.visible) return undefined;
    if (this.blockedRequired(name)) {
      return `${FORM_TEXTS.required}: ${field.label}`;
    }
    if (this.state.reenter.includes(name)) {
      return FORM_TEXTS.reenter(field.label);
    }
    const set = InputForm.setBlock(field);
    return set ?? field.issues[0];
  }

  /**
   * Замечания всей формы: без поля или с полем, которого у формы нет. Отправку
   * не держат — исправить в них нечего; повтор текста не повторяется.
   */
  notes(): readonly string[] {
    const names = new Set(this.state.fields.map((field) => field.name));
    const texts: string[] = [];
    for (const issue of this.state.issues) {
      if (issue.field !== undefined && names.has(issue.field)) continue;
      if (!texts.includes(issue.text)) texts.push(issue.text);
    }
    return texts;
  }

  /** Маршрут по видимым полям: порядок, состояние шага и «Шаг N/M». */
  route(): FormRoute {
    return FormRoute.of(this.fields().filter((field) => field.visible));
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
    if (!readiness.ready) {
      this.observer.reveal(this.visibleNames());
      return err({ reasons: readiness.reasons });
    }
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
    this.observer.add(
      issues.flatMap((issue) =>
        issue.field === undefined || !names.has(issue.field)
          ? []
          : [issue.field],
      ),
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
    const editing = spec.editing ?? this.state.editing;
    const values: Record<string, FormValue> = {};
    for (const field of spec.fields) {
      if (FieldDescription.secret(field)) continue;
      const kept = InputForm.touched(this.state, field.name)
        ? this.state.values[field.name]
        : InputForm.asValue(field.initial);
      if (kept !== undefined) values[field.name] = kept;
    }
    this.state = {
      ...this.state,
      fields: spec.fields.map((field) => InputForm.withoutSecret(field)),
      values,
      reenter: this.state.reenter.filter((name) =>
        spec.fields.some((field) => field.name === name),
      ),
      cleared: InputForm.clearedAfterRebase(spec.fields, this.state, editing),
      issues: InputForm.keptIssues(this.state.issues),
      ...(spec.editing === undefined ? {} : { editing: spec.editing }),
    };
  }

  /** Поле трогал человек: введено или очищено — свежего `initial` ему не кладут. */
  private static touched(state: FormState, name: string): boolean {
    return state.entered.includes(name) || state.cleared.includes(name);
  }

  /**
   * Метки очистки после смены полей: остаются только у полей, где очистка
   * по-прежнему уходит `null`; иначе показанное значение разошлось бы с
   * отправленным.
   */
  private static clearedAfterRebase(
    fields: readonly ActionField[],
    state: FormState,
    editing: FormState['editing'],
  ): readonly string[] {
    const isEditing = editing !== undefined;
    return state.cleared.filter((name) => {
      const field = fields.find((item) => item.name === name);
      return field !== undefined && InputForm.clearsToNull(field, isEditing);
    });
  }

  /** Сохраняемое состояние: без значения секрета и без его `initial`. */
  toJSON(): FormJson {
    const { requestId, fields, values, entered, cleared, issues, editing } =
      this.state;
    const secrets = [
      ...new Set([...this.state.reenter, ...this.secrets.keys()]),
    ];
    return {
      form: FORM_JSON_VERSION,
      requestId,
      ...(editing === undefined ? {} : { editing }),
      fields: fields.map((field) => InputForm.withoutSecret(field)),
      values: { ...values },
      entered,
      secrets,
      cleared: [...cleared],
      issues: issues.map(({ field, text }) =>
        field === undefined ? { text } : { field, text },
      ),
    };
  }

  /** Поле с выведенными из состояния значениями; `initial` секрета нет. */
  private toFormField(
    field: ActionField,
    issues: ReadonlyMap<string, readonly string[]>,
    visible: boolean,
  ): FormField {
    const shown = InputForm.withoutSecret(field);
    return {
      ...shown,
      value: FieldDescription.secret(shown)
        ? undefined
        : this.state.values[shown.name],
      source: this.source(shown),
      changed: this.changed(shown),
      assigned: this.assigned(shown),
      visible,
      clearable: InputForm.clearable(shown, this.state.editing !== undefined),
      issues: visible ? [...(issues.get(shown.name) ?? [])] : [],
    };
  }

  /** Откуда значение: секрет назван введённым, если он есть в памяти. */
  private source(field: ActionField): FormValueSource {
    if (FieldDescription.secret(field)) {
      return this.secrets.has(field.name) ? 'entered' : 'empty';
    }
    if (this.state.cleared.includes(field.name)) return 'cleared';
    if (this.state.entered.includes(field.name)) return 'entered';
    return this.state.values[field.name] === undefined ? 'empty' : 'initial';
  }

  /** Значение отличается от начального; в создании — никогда. */
  private changed(field: ActionField): boolean {
    if (this.state.editing === undefined) return false;
    if (FieldDescription.secret(field)) return this.secrets.has(field.name);
    if (this.state.cleared.includes(field.name)) return true;
    return !InputForm.sameValue(
      this.state.values[field.name],
      InputForm.asValue(field.initial),
    );
  }

  /** Секрет задан на сервере или введён сейчас; у прочих полей — нет. */
  private assigned(field: ActionField): boolean {
    if (!FieldDescription.secret(field)) return false;
    return field.assigned === true || this.secrets.has(field.name);
  }

  /**
   * Опрос одного поля — тот же код, что у сервера, с текстом схемы; слова ядра
   * о виде дня — своими словами формы (`dayIssue`).
   */
  private issueOf(
    field: ActionField,
    value: FormValue,
  ): FieldIssue | undefined {
    const checked = this.input.checkFields({ [field.name]: value });
    const issue = checked.ok ? undefined : checked.error.issues[0];
    return issue === undefined
      ? undefined
      : InputForm.dayIssue(field, value, issue);
  }

  /**
   * Замечание дня словами формы. Заменяются только слова ядра о виде — свой
   * текст схемы остаётся. Дата по образцу, дошедшая сюда как есть, — дня нет
   * в календаре (настоящий день `FieldDate` уже перевёл в ISO). Значение не
   * переписывается: голый `v.isoDate()` принял бы ISO несуществующего дня.
   */
  private static dayIssue(
    field: ActionField,
    value: FormValue,
    issue: FieldIssue,
  ): FieldIssue {
    if (field.format !== 'date' || issue.text !== CORE_DAY_KIND) return issue;
    return {
      ...issue,
      text: DAY_TEXT.test(String(value))
        ? FORM_TEXTS.noSuchDay
        : FORM_TEXTS.dayPattern,
    };
  }

  /** Имена видимых полей на текущих значениях — единственная точка видимости. */
  private visibleNames(): ReadonlySet<string> {
    if (this.visible?.state === this.state) return this.visible.names;
    const names = this.visibility().names(this.conditions());
    this.visible = { state: this.state, names };
    return names;
  }

  /**
   * Части снимка для наблюдателя: поля, маршрут, готовность одной точкой и
   * замечания формы. Отправку держат и пределы поля (`blockOf`) — причина
   * первого такого поля по порядку маршрута.
   */
  private snapshotParts(): FormSnapshotParts {
    const steps = this.route().steps;
    const readiness = this.readiness();
    let ready = readiness.ready;
    let reason = readiness.reason();
    if (ready) {
      for (const step of steps) {
        const block = this.blockOf(step.name);
        if (block === undefined) continue;
        ready = false;
        reason = block;
        break;
      }
    }
    return {
      fields: this.fields(),
      steps,
      ready,
      ...(reason === undefined ? {} : { reason }),
      notes: this.notes(),
    };
  }

  /** Видимость по полям состояния — одна точка для формы и сервера. */
  private visibility(): FieldVisibility {
    return FieldVisibility.of(this.state.fields);
  }

  /** Значения для условий; очищенное поле — «нет значения». */
  private conditions(): Readonly<Record<string, unknown>> {
    return InputForm.conditionValues(this.state);
  }

  /**
   * Значения для условий: очищенное поле — «нет значения». Скрытые поля
   * отсекает `FieldVisibility` по одному проходу.
   */
  private static conditionValues(
    state: FormState,
  ): Readonly<Record<string, unknown>> {
    const values: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(state.values)) {
      if (!state.cleared.includes(name)) values[name] = value;
    }
    return values;
  }

  /**
   * Замечания межполевой проверки входа: считаются из текущих значений,
   * а не хранятся в состоянии, и в `toJSON()` не идут. Межполевое замечание —
   * то, что досталось видимому полю формы, которое заполнено, само по себе
   * схеме подходит и которого ещё нет в состоянии (его записало поле или
   * отказ сервера). Хранить его нельзя: valibot называет поле-адресата
   * проверки, но не её участников — снять замечание правкой любого из них
   * можно только пересчётом. Состояние неизменяемо, поэтому кэш — одна пара
   * «состояние → замечания»: правка даёт новую ссылку и новый расчёт.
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
   * Замечание межполевое: видимое поле есть у формы, заполнено (значение или
   * введённый секрет), своей проверкой чисто, и такого же замечания нет в
   * состоянии.
   */
  private isCross(issue: FieldIssue): boolean {
    const name = issue.field;
    if (name === undefined) return false;
    if (!this.visibleNames().has(name)) return false;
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

  /**
   * Поле требуется при видимости и пусто: тот же расчёт, что у готовности, —
   * причина `required` на это поле.
   */
  private blockedRequired(name: string): boolean {
    return this.readiness().reasons.some(
      (reason) => reason.kind === 'required' && reason.field === name,
    );
  }

  /**
   * Набор вне пределов — причина словами ядра (`few`/`many`) вместо текста
   * схемы; в пределах и у не-набора — `undefined`.
   */
  private static setBlock(field: FormField): string | undefined {
    if (field.kind !== 'choices') return undefined;
    const count = Array.isArray(field.value) ? field.value.length : 0;
    if (count === 0) return undefined;
    const { minLength, maxLength } = field.limits ?? {};
    if (minLength !== undefined && count < minLength) {
      return FORM_TEXTS.few(minLength);
    }
    if (maxLength !== undefined && count > maxLength) {
      return FORM_TEXTS.many(maxLength);
    }
    return undefined;
  }

  /**
   * Запись набора поля: пустой набор — «значения нет», ключ убирается, а
   * «введено» помнится. Замечание поля считается заново по схеме.
   */
  private storeSet(field: ActionField, set: readonly string[]): void {
    const value = set.length === 0 ? undefined : set;
    const added = value === undefined ? undefined : this.issueOf(field, value);
    const issues = InputForm.keptIssues(this.state.issues, field.name);
    this.state = {
      ...this.state,
      values: InputForm.withValue(this.state.values, field.name, value),
      entered: InputForm.enteredWith(this.state.entered, field.name),
      cleared: InputForm.withoutName(this.state.cleared, field.name),
      issues: added === undefined ? issues : [...issues, added],
    };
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
    return {
      requestId,
      fields,
      values,
      entered: [],
      reenter: [],
      cleared: [],
      issues: [],
      editing,
    };
  }

  /** Готовое состояние из разобранного `FormJson`. */
  private static stateOf(json: unknown): Result<FormState, FormJsonError> {
    const parsed = v.safeParse(FORM_JSON, json);
    if (!parsed.success) {
      return err({ reason: `черновик не формата ${FORM_JSON_VERSION}` });
    }
    const { requestId, editing, values, entered, cleared, issues } =
      parsed.output;
    const shown = parsed.output.fields.map(InputForm.fieldOfJson);
    const secrets = shown.filter((field) => FieldDescription.secret(field));
    const hidden = new Set(secrets.map((field) => field.name));
    return ok({
      requestId,
      editing,
      fields: shown.map((field) => InputForm.withoutSecret(field)),
      values: InputForm.orderedValues(
        shown,
        InputForm.withoutNames(values, hidden),
      ),
      entered: entered.filter((name) => !hidden.has(name)),
      reenter: [...new Set(parsed.output.secrets ?? [])].filter((name) =>
        hidden.has(name),
      ),
      cleared: cleared.filter((name) => !hidden.has(name)),
      issues,
    });
  }

  /** Поле черновика: `when` разбирается заново, неразбираемое — ключей нет. */
  private static fieldOfJson(raw: FormFieldJson): ActionField {
    const { when, whenOptional, ...rest } = raw;
    const condition = FieldDescription.condition(when);
    if (condition === undefined) return rest;
    return {
      ...rest,
      when: condition,
      ...(whenOptional === true ? { whenOptional: true as const } : {}),
    };
  }

  /** Значения набора приводятся к порядку вариантов и без дублей. */
  private static orderedValues(
    fields: readonly ActionField[],
    values: Readonly<Record<string, FormValue>>,
  ): Readonly<Record<string, FormValue>> {
    const out: Record<string, FormValue> = {};
    for (const [name, value] of Object.entries(values)) {
      const field = fields.find((item) => item.name === name);
      if (
        field !== undefined &&
        field.kind === 'choices' &&
        Array.isArray(value)
      ) {
        const set = InputForm.ordered(field, value);
        if (set.length > 0) out[name] = set;
        continue;
      }
      out[name] = value;
    }
    return out;
  }

  /** Набор поля: массив строк из значения. */
  private static setOf(value: unknown): readonly string[] {
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === 'string');
    }
    return [];
  }

  /** Вариант по значению, затем по подписи; неизвестный — своей строкой. */
  private static choiceOf(
    field: ActionField,
    raw: string | number | boolean,
  ): string {
    const text = String(raw);
    const choice =
      field.choices?.find((item) => String(item.value) === text) ??
      field.choices?.find((item) => item.label === text);
    return choice === undefined ? text : String(choice.value);
  }

  /** Набор без дублей в порядке вариантов; неизвестные — в конце, как пришли. */
  private static ordered(
    field: ActionField,
    values: readonly string[],
  ): readonly string[] {
    const order = new Map<string, number>();
    for (const [index, choice] of (field.choices ?? []).entries()) {
      order.set(String(choice.value), index);
    }
    const unique = [...new Set(values)];
    return unique.sort(
      (left, right) =>
        (order.get(left) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(right) ?? Number.MAX_SAFE_INTEGER),
    );
  }

  /**
   * Очистка в правке недоступна: необязательное поле без `null` со значением.
   * Требуемое при видимости поле (`FieldDescription.required`) очищается, как
   * в создании: значения нет, готовность блокирует `required`.
   */
  private static refusesClear(field: ActionField, editing: boolean): boolean {
    if (!editing) return false;
    if (FieldDescription.secret(field)) return false;
    if (FieldDescription.required(field)) return false;
    if (field.nullable === true) return false;
    return InputForm.asValue(field.initial) !== undefined;
  }

  /** Очистка уходит `null`: необязательное поле с `null` в правке и со значением. */
  private static clearsToNull(field: ActionField, editing: boolean): boolean {
    if (!editing) return false;
    if (field.nullable !== true) return false;
    if (FieldDescription.required(field)) return false;
    return InputForm.asValue(field.initial) !== undefined;
  }

  /** Очистка доступна: у поля без `null` в правке — только когда значения нет. */
  private static clearable(field: ActionField, editing: boolean): boolean {
    return !InputForm.refusesClear(field, editing);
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

  /**
   * Вход действия по видимым полям формы: пустые не входят, секрет — если
   * введён, очищенное в правке поле — `null`.
   */
  private static rawInput(
    state: FormState,
    secrets: ReadonlyMap<string, FormValue>,
  ): Record<string, unknown> {
    const visible = FieldVisibility.of(state.fields).names(
      InputForm.conditionValues(state),
    );
    const raw: Record<string, unknown> = {};
    for (const field of state.fields) {
      if (!visible.has(field.name)) continue;
      if (FieldDescription.secret(field)) {
        const secret = secrets.get(field.name);
        if (secret !== undefined) raw[field.name] = secret;
        continue;
      }
      if (state.cleared.includes(field.name)) {
        raw[field.name] = null;
        continue;
      }
      const value = state.values[field.name];
      if (value === undefined || value === '') continue;
      if (Array.isArray(value) && value.length === 0) continue;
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

  /**
   * Значение поля из данных: скаляр или набор строк. Объекты в значение поля
   * не входят.
   */
  private static asValue(value: unknown): FormValue | undefined {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    if (
      Array.isArray(value) &&
      value.every((item) => typeof item === 'string')
    ) {
      return value;
    }
    return undefined;
  }

  /** Сравнение значений: наборы — как наборы, прочее — строго. */
  private static sameValue(left: unknown, right: unknown): boolean {
    if (Array.isArray(left) && Array.isArray(right)) {
      return (
        left.length === right.length &&
        left.every((item) => right.includes(item))
      );
    }
    return left === right;
  }

  /** Строка человека в значение поля по виду: число, дата, вариант. */
  private static inputValue(
    field: ActionField,
    raw: string | number | boolean | readonly string[],
    zone: string | undefined,
  ): FormValue {
    const text = Array.isArray(raw) ? raw.join(' ') : raw;
    if (field.kind === 'number') {
      return typeof text === 'number'
        ? text
        : new FieldInput(field).value(String(text));
    }
    if (field.kind === 'date' && field.format !== undefined) {
      return FieldDate.of(field.format, zone).parse(String(text));
    }
    if (field.choices !== undefined && typeof text === 'string') {
      const choice =
        field.choices.find((item) => String(item.value) === text) ??
        field.choices.find((item) => item.label === text);
      if (choice !== undefined) return choice.value;
    }
    return text;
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

  /** Записи с новым значением поля; `undefined` убирает ключ. */
  private static withValue(
    values: Readonly<Record<string, FormValue>>,
    name: string,
    value: FormValue | undefined,
  ): Readonly<Record<string, FormValue>> {
    return value === undefined
      ? InputForm.without(values, name)
      : { ...values, [name]: value };
  }

  /** Имена с `name` в конце, без повторов. */
  private static enteredWith(
    names: readonly string[],
    name: string,
  ): readonly string[] {
    return names.includes(name) ? names : [...names, name];
  }

  /** Имена без `name`. */
  private static withoutName(
    names: readonly string[],
    name: string,
  ): readonly string[] {
    return names.filter((item) => item !== name);
  }
}
