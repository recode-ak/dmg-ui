import { FieldDescription } from '../schema/field-description';
import type { FieldIssue } from '../schema/schema-check.types';
import { FORM_TEXTS } from './input-form.const';
import type { FormBlock, FormField } from './input-form.types';

/**
 * Готовность формы к отправке: причины данными и текст первой из них.
 * Порядок причин постоянный — обязательные поля, замечания полей, «ничего не
 * изменилось»: канал показывает причину, которая ждёт человека раньше.
 * Замечание на всю форму отправку не держит: исправить в нём нечего.
 */
export class FormReadiness {
  readonly ready: boolean;
  readonly reasons: readonly FormBlock[];
  private readonly labels: ReadonlyMap<string, string>;

  private constructor(
    fields: readonly FormField[],
    reasons: readonly FormBlock[],
  ) {
    this.reasons = reasons;
    this.ready = reasons.length === 0;
    this.labels = new Map(fields.map((field) => [field.name, field.label]));
  }

  /**
   * Причины по полям и замечаниям сервера; `editing` — правка, где ни одно
   * значение не изменилось.
   */
  static of(
    fields: readonly FormField[],
    issues: readonly FieldIssue[],
    editing: boolean,
  ): FormReadiness {
    const required: FormBlock[] = [];
    for (const field of fields) {
      if (field.optional || !FormReadiness.empty(field)) continue;
      required.push({ kind: 'required', field: field.name });
    }
    const found: FormBlock[] = issues.flatMap((issue) =>
      issue.field === undefined
        ? []
        : [{ kind: 'issue' as const, field: issue.field, text: issue.text }],
    );
    const unchanged: FormBlock[] =
      editing && !fields.some((field) => field.changed)
        ? [{ kind: 'unchanged' }]
        : [];
    return new FormReadiness(fields, [...required, ...found, ...unchanged]);
  }

  /** Текст первой причины: подписи полей через запятую, больше трёх — с «и ещё». */
  reason(): string | undefined {
    const [first] = this.reasons;
    if (first === undefined) return undefined;
    if (first.kind === 'unchanged') return FORM_TEXTS.unchanged;
    if (first.kind === 'required') {
      return `${FORM_TEXTS.required}: ${this.list(this.names('required'))}`;
    }
    return `${FORM_TEXTS.issue}: ${this.list(this.names('issue'))}`;
  }

  /** Поле пусто: у секрета — не задано и не введено. */
  private static empty(field: FormField): boolean {
    if (FieldDescription.secret(field)) return !field.assigned;
    return field.value === undefined || field.value === '';
  }

  /** Имена полей причин этого вида без повторов, в порядке причин. */
  private names(kind: 'required' | 'issue'): string[] {
    const out: string[] = [];
    for (const reason of this.reasons) {
      if (reason.kind !== kind || reason.field === undefined) continue;
      if (!out.includes(reason.field)) out.push(reason.field);
    }
    return out;
  }

  /** Подписи полей; больше трёх — первые три и «и ещё k». */
  private list(names: readonly string[]): string {
    const labels = names.map((name) => this.labels.get(name) ?? name);
    if (labels.length <= 3) return labels.join(', ');
    const rest = labels.length - 3;
    return `${labels.slice(0, 3).join(', ')} и ещё ${rest}`;
  }
}
