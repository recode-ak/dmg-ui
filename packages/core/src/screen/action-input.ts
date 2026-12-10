import { err, ok, type Result } from 'dmg-core';
import type * as v from 'valibot';
import type { InputSchema } from '../manifest/screen-def.types';
import { FieldDescription } from '../schema/field-description';
import type { FieldKind } from '../schema/field-description.types';
import { FieldShow } from '../schema/field-show';
import { FIELD_TEXTS } from '../schema/field-texts.const';
import { FieldVisibility } from '../schema/field-visibility';
import { SchemaCheck } from '../schema/schema-check';
import type { FieldIssue } from '../schema/schema-check.types';
import type { ActionField, InputRejection } from './action-input.types';
import type { Choice, FieldValues } from './screen-code.types';

export type { ActionField, InputRejection } from './action-input.types';

/**
 * Вход действия над схемой `input` — объектом полей. Даёт поля для сбора
 * входа каналом и проверку сырого входа с отказом по полям. Поле с условием
 * видимости (`fieldWhen`) в схеме необязательное (UI-40): ключи скрытых полей
 * срезаются до проверки, а незаполненное видимое условно-обязательное поле
 * получает замечание «Заполни» — то же, что форма считает причиной
 * `required`.
 */
export class ActionInput<S extends InputSchema = InputSchema> {
  readonly schema: S;
  /** Поля по схеме: общий разбор для `fields()` и проверки условий. */
  private shapes: readonly ActionField[] | undefined;
  /** Имена полей схемы — для отсева ключей скрытых за один проход. */
  private names: ReadonlySet<string> | undefined;

  constructor(schema: S) {
    this.schema = schema;
  }

  /**
   * Поля входа в порядке схемы — описание `FieldDescription`. Варианты, если
   * их не задал код экрана: у булева — `Да` и `Нет`, у `picklist` и у
   * множественного выбора `choices` — значения.
   */
  fields(): readonly ActionField[] {
    return this.shapesOf();
  }

  /**
   * Сырой вход по схеме: выход схемы или все замечания по полям. Ключи скрытых
   * полей отбрасываются до проверки, схема проверяется исходная — без
   * пересборки. Незаполненные видимые условно-обязательные поля
   * добавляют замечание к замечаниям схемы в одном отказе.
   */
  check(raw: unknown): Result<v.InferOutput<S>, InputRejection> {
    if (!ActionInput.isRecord(raw)) return this.plainCheck(raw);
    const visibility = FieldVisibility.of(this.shapesOf());
    const visible = visibility.names(raw);
    const names = this.fieldNames();
    const kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (names.has(key) && !visible.has(key)) continue;
      kept[key] = value;
    }
    const checked = new SchemaCheck(this.schema).run(kept);
    const flagged = new Set(
      checked.ok ? [] : checked.error.map(({ field }) => field),
    );
    // Замечание схемы на поле уже говорит, что не так: второе «Заполни»
    // о том же поле не добавляется.
    const missing: readonly FieldIssue[] = visibility
      .missing(raw)
      .filter((field) => !flagged.has(field))
      .map((field) => ({ field, text: FIELD_TEXTS.required }));
    if (!checked.ok) {
      return err({ issues: [...checked.error, ...missing] });
    }
    return missing.length === 0 ? checked : err({ issues: missing });
  }

  /**
   * Часть полей по их схемам — для начальных значений: каждое значение
   * проверяется схемой своего поля, ключ вне схемы — замечание.
   */
  checkFields(values: FieldValues): Result<FieldValues, InputRejection> {
    const out: Record<string, unknown> = {};
    const issues: FieldIssue[] = [];
    for (const [field, value] of Object.entries(values)) {
      const entry = this.schema.entries[field];
      if (entry === undefined) {
        issues.push({ field, text: 'Поля нет во входе действия' });
        continue;
      }
      const res = new SchemaCheck(entry).run(value);
      if (res.ok) out[field] = res.value;
      else issues.push(...res.error.map(({ text }) => ({ field, text })));
    }
    return issues.length === 0 ? ok(out) : err({ issues });
  }

  /** Поля по схеме — один раз на экземпляр. */
  private shapesOf(): readonly ActionField[] {
    if (this.shapes !== undefined) return this.shapes;
    const shapes = Object.entries(this.schema.entries).map(([name, entry]) => {
      const { options, ...field } = FieldShow.of(entry).apply(
        new FieldDescription(name, entry).describe(),
      );
      const choices = ActionInput.implicitChoices(field.kind, options);
      return choices === undefined ? field : { ...field, choices };
    });
    this.shapes = shapes;
    return shapes;
  }

  private fieldNames(): ReadonlySet<string> {
    this.names ??= new Set(this.shapesOf().map((field) => field.name));
    return this.names;
  }

  private plainCheck(raw: unknown): Result<v.InferOutput<S>, InputRejection> {
    const res = new SchemaCheck(this.schema).run(raw);
    return res.ok ? res : err({ issues: res.error });
  }

  private static implicitChoices(
    kind: FieldKind,
    options: readonly string[] | undefined,
  ): readonly Choice[] | undefined {
    if (kind === 'boolean') {
      return [
        { value: true, label: 'Да' },
        { value: false, label: 'Нет' },
      ];
    }
    return options?.map((option) => ({ value: option, label: option }));
  }

  private static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
