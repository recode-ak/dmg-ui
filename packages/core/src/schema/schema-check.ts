import { err, ok, type Result, SensitiveMask } from 'dmg-core';
import * as v from 'valibot';
import type { FieldIssue } from './schema-check.types';

export type { FieldIssue } from './schema-check.types';

/**
 * Текст замечания поля-секрета: текст схемы повторяет полученное значение,
 * а оно не должно покидать ни форму, ни сервер.
 */
export const SECRET_ISSUE_TEXT = 'Значение не подходит';

/** Обход схемы в поисках метки `F.sensitive`; кэш — на схеме. */
const SENSITIVE = new SensitiveMask();

/**
 * Проверка внешнего значения по схеме с отказом в форме замечаний по полям.
 * Одна форма отказа для адреса (`invalidParams`) и входа действия
 * (`InputRejection`): поле — ключ первого уровня из пути замечания, текст —
 * из схемы; у поля-секрета текст один (`SECRET_ISSUE_TEXT`).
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

  /** Текст замечания: у секрета значение не повторяется — текст один. */
  static text(secret: boolean, message: string): string {
    return secret ? SECRET_ISSUE_TEXT : message;
  }

  private issueOf(issue: v.BaseIssue<unknown>): FieldIssue {
    const key = issue.path?.[0]?.key;
    const field = key === undefined ? undefined : String(key);
    const text = SchemaCheck.text(this.secretAt(field), issue.message);
    return field === undefined ? { text } : { field, text };
  }

  /**
   * Замечание принадлежит секрету: поле по ключу первого уровня, а без
   * ключа — сама схема. Схема-объект секретом целиком не бывает: её поля
   * проверяются отдельно, и текст о значении целиком не маскируется.
   */
  private secretAt(field: string | undefined): boolean {
    if (field !== undefined) return SENSITIVE.isSensitive(this.schema, field);
    return (
      !SENSITIVE.isObject(this.schema) &&
      SENSITIVE.containsSensitive(this.schema)
    );
  }
}
