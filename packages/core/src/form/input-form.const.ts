import * as v from 'valibot';
import { FIELD_KINDS } from '../schema/field-description.const';
import { FIELD_TEXTS } from '../schema/field-texts.const';

/** Версия формата `FormJson`: своя, снимок беседы не переиспользуется. */
export const FORM_JSON_VERSION = 1;

/** Форматы даты, которые ядро разбирает и показывает (`FieldFormat`). */
const FIELD_FORMATS = ['date', 'datetime', 'timestamp'] as const;

/**
 * Поле `FormJson`: описание поля входа и то, что к нему добавил код экрана.
 * Схема написана руками: valibot-схемы у `ActionField` нет (поле собирает
 * `FieldDescription`), а у пакета канала свой формат снимка.
 */
export const FORM_FIELD = v.object({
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
  initial: v.optional(
    v.union([v.string(), v.number(), v.boolean(), v.array(v.string())]),
  ),
  secret: v.optional(v.literal(true)),
  format: v.optional(v.picklist(FIELD_FORMATS)),
  assigned: v.optional(v.literal(true)),
  layout: v.optional(v.literal('row')),
  /** Признак длинного текста: показ ввода решает канал. */
  long: v.optional(v.literal(true)),
  /** Условие из метаданных поля; неразбираемое — ключа нет. */
  when: v.optional(v.unknown()),
  whenOptional: v.optional(v.literal(true)),
  nullable: v.optional(v.literal(true)),
});

/**
 * Черновик формы: своя версия формата; незнакомые ключи `v.object`
 * отбрасывает — черновик старше или новее читается тем, что понял.
 */
export const FORM_JSON = v.object({
  form: v.literal(FORM_JSON_VERSION),
  requestId: v.string(),
  editing: v.optional(v.object({ version: v.optional(v.number()) })),
  fields: v.array(FORM_FIELD),
  values: v.record(
    v.string(),
    v.union([v.string(), v.number(), v.boolean(), v.array(v.string())]),
  ),
  entered: v.array(v.string()),
  secrets: v.optional(v.array(v.string())),
  cleared: v.optional(v.array(v.string()), []),
  issues: v.array(
    v.object({
      field: v.optional(v.string()),
      text: v.string(),
    }),
  ),
});

/**
 * Тексты ядра формы (D-UI-135). Ядро называет причину и подпись поля, показ
 * значков, «Отправляю…» и подтверждение отмены — дело канала.
 */
export const FORM_TEXTS = {
  /** Обязательное видимое поле пусто; текст общий с сервером — `FIELD_TEXTS`. */
  required: FIELD_TEXTS.required,
  /** У поля замечание; текст замечания — у поля и в итоге. */
  issue: 'Исправьте',
  /** Правка: все значения равны начальным. */
  unchanged: 'Ничего не изменилось',
  /** Значения необязательного поля нет. */
  empty: '—',
  yes: 'Да',
  no: 'Нет',
  /** Итог секрета: значение введено сейчас или задано на сервере. */
  secretSet: 'задано',
  secretUnset: 'не задано',
  /** Правка: поле без `null` в схеме очистить нельзя — нужен исходный текст. */
  clearRefused: 'Очистить нельзя — верни исходное значение или введи новое',
  /** Подпись шага маршрута; «Шаг N/M». */
  step: (number: number, total: number) => `Шаг ${number}/${total}`,
  /** Пустой ввод поля-секрета: значение остаётся прежним. */
  secretHint: 'Пустой ввод — оставить как есть',
  /** Подсказка формата даты полю; у `date` части времени нет. */
  format: (format: (typeof FIELD_FORMATS)[number]) =>
    format === 'date' ? 'Формат: ДД.ММ.ГГГГ' : 'Формат: ДД.ММ.ГГГГ ЧЧ:ММ',
  /** Множественный выбор ниже минимума; число — `limits.minLength`. */
  few: (n: number) => `Выбери хотя бы ${n}`,
  /** Множественный выбор сверх предела; число — `limits.maxLength`. */
  many: (m: number) => `Не больше ${m} — сними один из выбранных`,
  /** Секрет был введён до перезапуска: значение не сохранено, нужен ввод заново. */
  reenter: (label: string) => `Введи заново: ${label}`,
  /** Конфликт версий: поля обновлены, введённое сохранено. */
  conflict:
    'Данные изменились — свежие значения подставлены, введённое осталось',
} as const;
