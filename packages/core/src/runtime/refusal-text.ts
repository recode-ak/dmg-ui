import {
  type AnyErrorDef,
  CoreErrors,
  type DomainError,
  ErrorText,
} from 'dmg-core';
import type { Refusal } from './outcome.types';

/**
 * Отказ для канала (D-UI-135): по ошибке и `catches` экрана. Текст — только
 * главная строка `ErrorText` (поля валидации человеку не идут, DEBT-3
 * `dmg-core`). Привязка кода к полю даёт `field`, если такое поле есть у
 * входа действия: канал кладёт замечание на поле, а не показывает отказ
 * экраном.
 */
export class RefusalText {
  private readonly codes: ReadonlySet<string>;
  private readonly fields: Readonly<Record<string, string>>;

  constructor(
    catches: readonly AnyErrorDef[],
    catchFields: Readonly<Record<string, string>> = {},
  ) {
    this.codes = new Set(catches.map((def) => def.code));
    this.fields = catchFields;
  }

  /** У экрана свой ответ на этот код. */
  catches(code: string): boolean {
    return this.codes.has(code);
  }

  /**
   * Отказ по ошибке; `fieldsOfAction` — имена полей входа действия: поле
   * привязки ставится, только если оно есть у входа.
   */
  of(error: DomainError, fieldsOfAction: readonly string[] = []): Refusal {
    const field = this.fields[error.code];
    return {
      code: error.code,
      text: ErrorText.of(error).summary,
      caught: this.catches(error.code),
      ...(field === undefined || !fieldsOfAction.includes(field)
        ? {}
        : { field }),
    };
  }

  /** Отказ на дефект кода экрана: `SERVER_INTERNAL`, своего ответа нет. */
  defect(): Refusal {
    const error = CoreErrors.SERVER_INTERNAL.make();
    return {
      code: error.code,
      text: ErrorText.of(error).summary,
      caught: false,
    };
  }
}
