import type { RouteStep } from './form-route.types';
import type { FormField } from './input-form.types';

/**
 * Снимок формы для подписки канала: данные JSON без функций и значений
 * секрета, одна ссылка до следующего изменения формы. `ready`/`reason` —
 * единая точка отправки, `shown` — раскрытые замечания.
 * @see docs/decisions.md D-UI-135
 */
export type FormSnapshot = {
  /** Номер изменения: растёт с каждой заменой состояния формы, не обязательно на единицу. */
  readonly revision: number;
  /** Все поля формы — то же, что `InputForm.fields()`. */
  readonly fields: readonly FormField[];
  /** Видимые шаги маршрута по порядку — то же, что `InputForm.route().steps`. */
  readonly steps: readonly RouteStep[];
  /** Готовность к отправке: готовность формы и ни одного поля с причиной. */
  readonly ready: boolean;
  /** Причина неготовности; у готовой формы ключа нет. */
  readonly reason?: string;
  /** Замечания всей формы — то же, что `InputForm.notes()`. */
  readonly notes: readonly string[];
  /** Раскрытые имена полей: замечания этих полей идут к показу. */
  readonly shown: readonly string[];
};

/** Снимок без номера изменения и раскрытых имён: их ведёт наблюдатель. */
export type FormSnapshotParts = Omit<FormSnapshot, 'revision' | 'shown'>;
