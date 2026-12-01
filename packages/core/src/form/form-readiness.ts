import { FieldDescription } from '../schema/field-description';
import type { FieldIssue } from '../schema/schema-check.types';
import { FORM_TEXTS } from './input-form.const';
import type { FormBlock, FormField } from './input-form.types';

/**
 * Готовность формы к отправке: причины данными и текст первой из них.
 * Порядок причин постоянный — обязательные поля, замечания полей, «ничего не
 * изменилось»: канал показывает причину, которая ждёт человека раньше.
 * Замечание на всю форму отправку не держит: исправить в нём нечего.
 * «Поле пусто» отвечает здесь же (`empty`) — этим ответом пользуется маршрут.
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
   * значение не изменилось. `missing` — видимые условно-обязательные поля без
   * значения: их считает `FieldVisibility.missing`, одна точка с сервером.
   */
  static of(
    fields: readonly FormField[],
    issues: readonly FieldIssue[],
    editing: boolean,
    missing: ReadonlySet<string> = new Set<string>(),
    reenter: ReadonlySet<string> = new Set<string>(),
  ): FormReadiness {
    const required: FormBlock[] = [];
    for (const field of fields) {
      const needed = !field.optional || missing.has(field.name);
      if (!needed || !FormReadiness.empty(field)) continue;
      required.push({ kind: 'required', field: field.name });
    }
    const again = fields.flatMap((field) => {
      if (!reenter.has(field.name)) return [];
      // Пустое обязательное поле уже названо причиной `required` — вторая
      // причина того же поля человеку ничего не добавляет.
      if (
        required.some(
          (reason) => reason.kind === 'required' && reason.field === field.name,
        )
      )
        return [];
      return [{ kind: 'reenter' as const, field: field.name }];
    });
    const found: FormBlock[] = issues.flatMap((issue) =>
      issue.field === undefined
        ? []
        : [{ kind: 'issue' as const, field: issue.field, text: issue.text }],
    );
    const unchanged: FormBlock[] =
      editing && !fields.some((field) => field.changed)
        ? [{ kind: 'unchanged' }]
        : [];
    return new FormReadiness(fields, [
      ...required,
      ...again,
      ...found,
      ...unchanged,
    ]);
  }

  /** Текст первой причины: подписи полей через запятую, больше трёх — с «и ещё». */
  reason(): string | undefined {
    const [first] = this.reasons;
    if (first === undefined) return undefined;
    if (first.kind === 'unchanged') return FORM_TEXTS.unchanged;
    if (first.kind === 'required') {
      return `${FORM_TEXTS.required}: ${this.list(this.names('required'))}`;
    }
    if (first.kind === 'reenter') {
      return FORM_TEXTS.reenter(this.labelOf(first.field));
    }
    return `${FORM_TEXTS.issue}: ${this.list(this.names('issue'))}`;
  }

  /** Поле пусто: у секрета — не задано и не введено, у набора — нет вариантов. */
  static empty(field: FormField): boolean {
    if (FieldDescription.secret(field)) return !field.assigned;
    const { value } = field;
    if (value === undefined || value === '') return true;
    return Array.isArray(value) && value.length === 0;
  }

  /** Имена полей причин этого вида без повторов, в порядке причин. */
  private names(kind: 'required' | 'issue'): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const reason of this.reasons) {
      if (reason.kind !== kind || reason.field === undefined) continue;
      if (seen.has(reason.field)) continue;
      seen.add(reason.field);
      out.push(reason.field);
    }
    return out;
  }

  /** Подписи полей; больше трёх — первые три и «и ещё k». */
  private list(names: readonly string[]): string {
    const labels = names.map((name) => this.labelOf(name));
    if (labels.length <= 3) return labels.join(', ');
    const rest = labels.length - 3;
    return `${labels.slice(0, 3).join(', ')} и ещё ${rest}`;
  }

  private labelOf(name: string): string {
    return this.labels.get(name) ?? name;
  }
}
