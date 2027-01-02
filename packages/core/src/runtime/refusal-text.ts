import {
  type AnyErrorDef,
  CoreErrors,
  type DomainError,
  ErrorText,
} from 'dmg-core';
import * as v from 'valibot';
import { FORM_TEXTS } from '../form/input-form.const';
import type { RepeatSpec } from '../manifest/screen-def.types';
import type { Refusal } from './outcome.types';

/**
 * Слова человеку вместо `label` ошибок ядра, которые говорят об устройстве
 * (D-UI-301): лог, журнал и агентский канал видят `label` как прежде.
 */
const CORE_WORDS: ReadonlyMap<string, string> = new Map([
  [CoreErrors.SERVICE_UNAVAILABLE.code, 'Сейчас не получилось'],
  [CoreErrors.SERVER_INTERNAL.code, 'Сейчас не получилось'],
  [CoreErrors.OUTPUT_VALIDATION.code, 'Сейчас не получилось'],
  [CoreErrors.OPERATION_NOT_FOUND.code, 'Сейчас не получилось'],
  [CoreErrors.VERSION_CONFLICT.code, 'Здесь уже что-то изменилось'],
]);

/**
 * Отказ для канала (D-UI-135): по ошибке и `catches` экрана. Текст — слова
 * `CORE_WORDS`, у прочих кодов — только главная строка `ErrorText` (поля валидации человеку не идут, DEBT-3
 * `dmg-core`). Привязка кода к полю даёт `field`, если такое поле есть у
 * входа действия: канал кладёт замечание на поле, а не показывает отказ
 * экраном. Код на форме (D-UI-235) поля не даёт: где он остаётся, спрашивает
 * исполнитель (`keepsForm`).
 */
export class RefusalText {
  private readonly codes: ReadonlySet<string>;
  private readonly fields: Readonly<Record<string, string>>;

  private readonly forms: ReadonlySet<string>;

  constructor(
    catches: readonly AnyErrorDef[],
    catchFields: Readonly<Record<string, string>> = {},
    catchForms: ReadonlySet<string> = new Set(),
  ) {
    this.codes = new Set(catches.map((def) => def.code));
    this.fields = catchFields;
    this.forms = catchForms;
  }

  /** У экрана свой ответ на этот код. */
  catches(code: string): boolean {
    return this.codes.has(code);
  }

  /** Отказ с этим кодом остаётся на форме действия, у которого она есть. */
  keepsForm(code: string): boolean {
    return this.forms.has(code);
  }

  /**
   * Отказ по ошибке; `fieldsOfAction` — имена полей входа действия: поле
   * привязки ставится, только если оно есть у входа.
   */
  of(error: DomainError, fieldsOfAction: readonly string[] = []): Refusal {
    const field = this.fields[error.code];
    const reason = RefusalText.reasonOf(error);
    return {
      code: error.code,
      text: RefusalText.textOf(error, reason),
      caught: this.catches(error.code),
      ...(field === undefined || !fieldsOfAction.includes(field)
        ? {}
        : { field }),
      ...(reason === undefined ? {} : { reason }),
    };
  }

  /**
   * Отказ действия с `repeat` (D-UI-292): сервис не ответил
   * (`unanswered`) — `again` и слова `note` или `FORM_TEXTS.again`; без
   * `repeat` и при прочих кодах — отказ как был.
   */
  static repeated(refusal: Refusal, repeat: RepeatSpec | undefined): Refusal {
    if (repeat === undefined || !RefusalText.unanswered(refusal)) {
      return refusal;
    }
    return {
      code: refusal.code,
      text: repeat === true ? FORM_TEXTS.again : repeat.note,
      caught: false,
      again: true,
    };
  }

  /**
   * Запрос уже исполнен: `REQUEST_CONFLICT` с другим входом (`input`) или
   * без хранимого ответа (`executed`); повторять его нечего. `in_progress` —
   * запрос ещё идёт, не исполнен. Каналы спрашивают только здесь.
   */
  static spent(refusal: Refusal): boolean {
    return (
      refusal.code === CoreErrors.REQUEST_CONFLICT.code &&
      (refusal.reason === 'input' || refusal.reason === 'executed')
    );
  }

  /**
   * Дело могло исполниться, хотя ответ — отказ: `SERVICE_UNAVAILABLE` и
   * `SERVER_INTERNAL` (ответ потерян или сбой по дороге), `REQUEST_CONFLICT`
   * (запрос уже принят). При `executed` исход известен — дело исполнено, и о
   * неизвестности канал тогда не говорит. `SERVICE_REFUSED` сюда не входит:
   * эту отправку сервис отверг. При `again` повтор безвреден — о
   * неизвестности не говорят. Каналы спрашивают только здесь.
   */
  static mayHaveRun(refusal: Refusal): boolean {
    if (refusal.again === true) return false;
    return (
      refusal.code === CoreErrors.REQUEST_CONFLICT.code ||
      refusal.code === CoreErrors.SERVICE_UNAVAILABLE.code ||
      refusal.code === CoreErrors.SERVER_INTERNAL.code
    );
  }

  /**
   * Чтение не ответило: `SERVICE_UNAVAILABLE` и `SERVER_INTERNAL` (сбой,
   * обрыв, дефект кода). Прочие коды — ответ: прежние данные показывать
   * нельзя. Про действие спрашивают `mayHaveRun`, список там другой.
   */
  static unanswered(refusal: Refusal): boolean {
    return (
      refusal.code === CoreErrors.SERVICE_UNAVAILABLE.code ||
      refusal.code === CoreErrors.SERVER_INTERNAL.code
    );
  }

  /** Слова отказа; у `REQUEST_CONFLICT` заменяется только `executed`. */
  private static textOf(error: DomainError, reason?: string): string {
    if (reason === 'executed') return 'Это уже сделано';
    return CORE_WORDS.get(error.code) ?? ErrorText.of(error).summary;
  }

  /** Причина `REQUEST_CONFLICT`: каналу важно, исполнен ли уже запрос. */
  private static reasonOf(error: DomainError): string | undefined {
    if (error.code !== CoreErrors.REQUEST_CONFLICT.code) return undefined;
    const parsed = v.safeParse(
      CoreErrors.REQUEST_CONFLICT.payload,
      error.payload,
    );
    return parsed.success ? parsed.output.reason : undefined;
  }

  /** Отказ на дефект кода экрана: `SERVER_INTERNAL`, своего ответа нет. */
  defect(): Refusal {
    const error = CoreErrors.SERVER_INTERNAL.make();
    return {
      code: error.code,
      text: RefusalText.textOf(error),
      caught: false,
    };
  }
}
