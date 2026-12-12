import { err, IssueText, ok, type Result } from 'dmg-core';
import * as v from 'valibot';
import type { FieldIssue } from './schema-check.types';

export type { FieldIssue } from './schema-check.types';

/**
 * Проверка внешнего значения по схеме с отказом в форме замечаний по полям.
 * Одна форма отказа для адреса (`invalidParams`) и входа действия
 * (`InputRejection`): поле — ключ первого уровня из пути замечания, текст —
 * из схемы; закрытые поля (`F.sensitive`, `F.secret`): нейтральный
 * `IssueText` ядра без значения.
 */
export class SchemaCheck<S extends v.GenericSchema = v.GenericSchema> {
  readonly schema: S;

  constructor(schema: S) {
    this.schema = schema;
  }

  /** Выход схемы или все замечания, которые она нашла. */
  run(raw: unknown): Result<v.InferOutput<S>, readonly FieldIssue[]> {
    const parsed = v.safeParse(this.schema, raw);
    if (parsed.success) return ok(parsed.output);
    return err(parsed.issues.map((issue) => this.issueOf(issue)));
  }

  /**
   * Текст замечаний для броска ошибки программиста (`ScreenDef.at`,
   * `ScreenExit.with`): `путь: текст` через «; », текст — `IssueText`
   * ядра, без значения закрытых полей (ERR-07), в отличие от `v.summarize`.
   */
  static summary(
    schema: v.GenericSchema,
    issues: readonly v.BaseIssue<unknown>[],
  ): string {
    return issues
      .map((issue) => {
        const text = IssueText.of(schema, issue);
        const path = v.getDotPath(issue);
        return path === null ? text : `${path}: ${text}`;
      })
      .join('; ');
  }

  private issueOf(issue: v.BaseIssue<unknown>): FieldIssue {
    const key = issue.path?.[0]?.key;
    const field = key === undefined ? undefined : String(key);
    const text = IssueText.of(this.schema, issue);
    return field === undefined ? { text } : { field, text };
  }
}
