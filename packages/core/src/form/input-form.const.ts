import * as v from 'valibot';
import { FIELD_KINDS } from '../schema/field-description.const';
import { FIELD_TEXTS } from '../schema/field-texts.const';

/** Версия формата `FormJson`: своя, снимок беседы не переиспользуется. */
export const FORM_JSON_VERSION = 1;

/** Форматы даты, которые ядро разбирает и показывает (`FieldFormat`). */
const FIELD_FORMATS = ['date', 'datetime', 'timestamp'] as const;

// Пределы черновика формы: поля, варианты, значения и имена — конечны, как у
// снимка беседы (D-UI-45): снимок проверяется в пределах, а не «строгой формой
// без размеров».

/** Полей в черновике: как предел `fields` снимка беседы. */
const MAX_FIELDS = 64;

/** Вариантов у поля набора: как предел `choices` снимка беседы. */
const MAX_FIELD_CHOICES = 1024;

/** Длина имени поля или ключа значения. */
const MAX_NAME_LENGTH = 256;

/** Длина подписи, подсказки и примера поля. */
const MAX_LABEL_LENGTH = 1024;

/** Длина строки значения — как у свободного текста сигнала беседы. */
const MAX_VALUE_LENGTH = 65_536;

/** Строка значения черновика и варианта поля. */
const VALUE_STRING = v.pipe(v.string(), v.maxLength(MAX_VALUE_LENGTH));

/** Имя поля или ключ значения. */
const NAME = v.pipe(v.string(), v.maxLength(MAX_NAME_LENGTH));

/** Подпись, подсказка или пример поля. */
const LABEL = v.pipe(v.string(), v.maxLength(MAX_LABEL_LENGTH));

/** Имена полей: списки черновика не длиннее `fields`. */
const NAMES = v.pipe(v.array(NAME), v.maxLength(MAX_FIELDS));

/**
 * Поле `FormJson`: описание поля входа и то, что к нему добавил код экрана.
 * Схема написана руками: valibot-схемы у `ActionField` нет (поле собирает
 * `FieldDescription`), а у пакета канала свой формат снимка.
 */
export const FORM_FIELD = v.object({
  name: NAME,
  label: LABEL,
  kind: v.picklist(FIELD_KINDS),
  optional: v.boolean(),
  hint: v.optional(LABEL),
  example: v.optional(v.union([LABEL, v.number(), v.boolean()])),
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
    v.pipe(
      v.array(
        v.object({
          value: v.union([VALUE_STRING, v.number(), v.boolean()]),
          label: LABEL,
        }),
      ),
      v.maxLength(MAX_FIELD_CHOICES),
    ),
  ),
  initial: v.optional(
    v.union([VALUE_STRING, v.number(), v.boolean(), v.array(VALUE_STRING)]),
  ),
  secret: v.optional(v.literal(true)),
  format: v.optional(v.picklist(FIELD_FORMATS)),
  assigned: v.optional(v.literal(true)),
  layout: v.optional(v.literal('row')),
  /** Признак длинного текста: показ ввода решает канал. */
  long: v.optional(v.literal(true)),
  /** Текст с оформлением: перевод в разметку и показ решает канал. */
  marked: v.optional(v.literal(true)),
  /** Подпись пропуска необязательного поля: показ решает канал. */
  skip: v.optional(LABEL),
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
  fields: v.pipe(v.array(FORM_FIELD), v.maxLength(MAX_FIELDS)),
  values: v.pipe(
    v.record(
      NAME,
      v.union([VALUE_STRING, v.number(), v.boolean(), v.array(VALUE_STRING)]),
    ),
    v.maxEntries(MAX_FIELDS),
  ),
  entered: NAMES,
  secrets: v.optional(NAMES),
  cleared: v.optional(NAMES, []),
  issues: v.pipe(
    v.array(
      v.object({
        field: v.optional(NAME),
        text: v.string(),
      }),
    ),
    v.maxLength(MAX_FIELDS),
  ),
});

/** Образец ввода даты: у `timestamp` с зоной — «по времени UTC+5». */
const datePattern = (
  format: (typeof FIELD_FORMATS)[number],
  zone?: string,
): string =>
  format === 'date'
    ? 'ДД.ММ.ГГГГ'
    : `ДД.ММ.ГГГГ ЧЧ:ММ${zone === undefined ? '' : ` по времени ${zone}`}`;

/**
 * Тексты ядра формы (D-UI-135). Ядро называет причину и подпись поля, показ
 * значков, «Отправляю…» и подтверждение отмены — дело канала.
 */
export const FORM_TEXTS = {
  /** Отказ действия с `repeat` без своих слов (D-UI-292). */
  again: 'Сейчас не получилось. Попробуй ещё раз.',
  /** Обязательное видимое поле пусто; текст общий с сервером — `FIELD_TEXTS`. */
  required: FIELD_TEXTS.required,
  /** У поля замечание; текст замечания — у поля и в итоге. */
  issue: 'Исправь',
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
  /** Дата введена по образцу, но такого дня в календаре нет. */
  noSuchDay: 'Такого дня нет в календаре',
  /**
   * Дата не того вида. Слова ядра называют вид схемы («ГГГГ-ММ-ДД»), а человек
   * вводит «ДД.ММ.ГГГГ» (`pattern`) — вид называет форма.
   */
  dayPattern: 'Нужен день в виде ДД.ММ.ГГГГ',
  /** Подпись строки формата даты. */
  formatLabel: 'Формат',
  /**
   * Образец ввода даты; у `date` части времени нет. `zone` — зона ввода
   * `timestamp` («UTC+5», `FieldDate.zoneText`): время человек вводит в ней.
   */
  pattern: datePattern,
  /** Подсказка формата даты полю: «Формат: <образец>». */
  format: (format: (typeof FIELD_FORMATS)[number], zone?: string) =>
    `Формат: ${datePattern(format, zone)}`,
  /** Множественный выбор ниже минимума; число — `limits.minLength`. */
  few: (n: number) => `Выбери хотя бы ${n}`,
  /** Множественный выбор сверх предела; число — `limits.maxLength`. */
  many: (m: number) => `Не больше ${m} — сними один из выбранных`,
  /** Секрет был введён до перезапуска: значение не сохранено, нужен ввод заново. */
  reenter: (label: string) => `Введи заново: ${label}`,
  /** Конфликт версий: поля обновлены, введённое сохранено. */
  conflict:
    'Данные изменились — свежие значения подставлены, введённое осталось',
  /** Отправка кончилась отказом, при котором дело могло исполниться. */
  unsure: 'Записалось ли, неизвестно.',
  /** Запрос с тем же ключом ещё исполняется. */
  stillRunning: 'Прошлая отправка ещё выполняется.',
  /** Что делать при неизвестном исходе, когда показать, как сейчас, нечем. */
  check: 'Проверь, прежде чем повторить.',
  /** Тот же ключ с другим входом: нынешний не записан, прежний — неизвестно. */
  superseded:
    'Эта отправка не записана, а прошлая могла записаться. Проверь, прежде чем отправлять ещё раз.',
} as const;
