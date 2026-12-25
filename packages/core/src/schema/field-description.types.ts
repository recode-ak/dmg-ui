import type * as v from 'valibot';
import type { FieldCondition } from './field-condition.types';
import type { FIELD_KINDS } from './field-description.const';
import type { FieldLayout } from './field-layout';

/** Вид поля: по нему канал выбирает ввод и приведение строки. */
export type FieldKind = (typeof FIELD_KINDS)[number];

/**
 * Пределы значения поля из схемы. Для числа — `min`, `max`, `integer`; для
 * строки и множественного выбора — `minLength`, `maxLength` (у выбора — число
 * вариантов). Пределов даты нет.
 */
export type FieldLimits = {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
};

/** Пример значения поля — первый скаляр `v.examples` схемы. */
export type FieldExample = string | number | boolean;

/**
 * Формат даты поля: что хранит значение и как его показывать человеку.
 * `date` и `datetime` наивные, `timestamp` — момент времени, показывается в зоне.
 */
export type FieldFormat = 'date' | 'datetime' | 'timestamp';

/**
 * Описание поля входа по его схеме — данные JSON: едут в снимок беседы и в
 * провод канала. `options` — варианты `picklist`; у вида `choices` их даёт
 * элемент массива, а у прочих видов их нет.
 */
export type FieldShape = {
  readonly name: string;
  readonly label: string;
  readonly kind: FieldKind;
  readonly optional: boolean;
  readonly hint?: string;
  readonly example?: FieldExample;
  readonly limits?: FieldLimits;
  readonly options?: readonly string[];
  /** Поле `F.secret`: значение не покидает сервер, в пример не идёт. */
  readonly secret?: true;
  /** Формат даты из pipe поля; у не-даты ключа нет. */
  readonly format?: FieldFormat;
  /** Раскладка вариантов из метаданных; читается только у вида `choice`. */
  readonly layout?: FieldLayout;
  /** Признак длинного текста из метаданных; читается только у вида `string`. */
  readonly long?: true;
  /** Текст с оформлением (`fieldMarked`); читается только у вида `string` без секрета. */
  readonly marked?: true;
  /**
   * Подпись скрыта в вопросе единственного поля (`fieldShow({ label: false })`,
   * D-UI-160): вопрос задаёт подсказка; шаг, итог, замечания и web держат её.
   */
  readonly labelHidden?: true;
  /**
   * Подпись пропуска необязательного поля (`fieldSkip`): канал называет ею
   * шаг дальше без значения; у обязательного поля ключа нет.
   */
  readonly skip?: string;
  /** Условие видимости из метаданных: поле видимо, пока оно выполнено. */
  readonly when?: FieldCondition;
  /** Условие необязательно и при видимости: поле не требуется, пока видимо. */
  readonly whenOptional?: true;
  /** Схема поля допускает `null`: очистка в правке шлёт `null`. */
  readonly nullable?: true;
};

/** Обёрнутая схема поля и то, что сняли обёртки необязательности и `null`. */
export type Unwrapped = {
  readonly wrapped: v.GenericSchema | undefined;
  readonly optional: boolean;
  readonly nullable: boolean;
};

/** Действие проверки в pipe схемы: тип и требование (предел). */
export type PipeAction = {
  readonly type: string;
  readonly requirement: unknown;
};

/** Вид и то, что от него зависит: пределы, варианты и формат даты. */
export type FieldCore = {
  readonly kind: FieldKind;
  readonly limits?: FieldLimits;
  readonly options?: readonly string[];
  readonly format?: FieldFormat;
};
