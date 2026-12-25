import {
  FieldMeaning,
  type FieldMeaningJson,
  SchemaMark,
  SensitiveMask,
} from 'dmg-core';
import * as v from 'valibot';
import type { FieldCondition } from './field-condition.types';
import { FieldConditions } from './field-conditions';
import type {
  FieldCore,
  FieldExample,
  FieldFormat,
  FieldLimits,
  FieldShape,
  PipeAction,
  Unwrapped,
} from './field-description.types';
import { FIELD_LAYOUT_KEY, type FieldLayout } from './field-layout';
import { FIELD_LONG_KEY } from './field-long';
import { FIELD_MARKED_KEY } from './field-marked';
import { FIELD_SKIP_KEY } from './field-skip';
import { FIELD_WHEN_KEY, FIELD_WHEN_OPTIONAL_KEY } from './field-when';

/** Действия pipe, по которым строка считается датой ISO, и её формат. */
const DATE_FORMATS: Readonly<Record<string, FieldFormat>> = {
  iso_date: 'date',
  iso_date_time: 'datetime',
  iso_timestamp: 'timestamp',
};

/** Обход схемы в поисках метки `F.secret`; кэш — на схеме. */
const SECRET = new SchemaMark('secret');

/** Обёртки, которые снимаются с поля: необязательность и допустимость `null`. */
const OPTIONAL_WRAPPERS = ['optional', 'exact_optional', 'nullish'] as const;
const NULL_WRAPPERS = ['nullable', 'nullish'] as const;

/** Условие видимости и то, требуется ли поле при видимости. */
type Visibility = {
  readonly when: FieldCondition;
  readonly optional: boolean;
};

/** Обход схемы в поисках метки `F.sensitive`; кэш — на схеме. */
const SENSITIVE = new SensitiveMask();

/**
 * Описание поля входа по его схеме valibot: подпись, вид, обязательность,
 * подсказка, пример и пределы; подпись, подсказка и пример — из смысла поля
 * ядра (`FieldMeaning`, D-UI-151). Одна схема на один канал-независимый разбор:
 * ни экрана, ни UI слой не знает, выход — данные JSON (`FieldShape`), их
 * каналы кладут в снимки и на провод.
 *
 * Поле под обёрткой (`optional`, `exact_optional`, `nullish`, `nullable`)
 * читается на двух уровнях: свои метаданные поля главнее, вид и пределы —
 * обёрнутой схемы. Вид не из поддержанных (объект, массив нестроковых
 * элементов, `v.date()`) — `string`: поле не должно ронять сборку вида.
 * @see docs/decisions.md D-UI-135
 */
export class FieldDescription {
  private readonly name: string;
  private readonly entry: v.GenericSchema;
  /** Схема без обёрток необязательности и `null`; у поля без обёрток — `undefined`. */
  private readonly wrapped: v.GenericSchema | undefined;
  /** Поле необязательное: `optional`, `exact_optional` или `nullish`. */
  private readonly optional: boolean;
  /** Схема поля допускает `null`: `nullable` или `nullish`. */
  private readonly nullable: boolean;
  /** Смысл поля из ядра: подпись, подсказка, пример. */
  private readonly meaning: FieldMeaningJson;

  constructor(name: string, entry: v.GenericSchema) {
    this.name = name;
    this.entry = entry;
    this.meaning = new FieldMeaning(entry).toJSON();
    const unwrapped = FieldDescription.unwrapOf(entry);
    this.wrapped = unwrapped.wrapped;
    this.optional = unwrapped.optional;
    this.nullable = unwrapped.nullable;
  }

  describe(): FieldShape {
    const { kind, limits, options, format } = this.core();
    const hint = this.hint();
    const example = this.example();
    const visibility = this.visibility();
    const layout = kind === 'choice' ? this.layout() : undefined;
    const long = kind === 'string' ? this.long() : undefined;
    const secret = FieldDescription.secret(this.entry);
    const marked = kind === 'string' && !secret ? this.marked() : undefined;
    const skip = this.optional ? this.skip() : undefined;
    return {
      name: this.name,
      label: this.label(),
      kind,
      optional: this.optional,
      ...(hint === undefined ? {} : { hint }),
      ...(example === undefined ? {} : { example }),
      ...(limits === undefined ? {} : { limits }),
      ...(options === undefined ? {} : { options }),
      ...(secret ? { secret: true as const } : {}),
      ...(format === undefined ? {} : { format }),
      ...(layout === undefined ? {} : { layout }),
      ...(long === undefined ? {} : { long }),
      ...(marked === undefined ? {} : { marked }),
      ...(skip === undefined ? {} : { skip }),
      ...(visibility === undefined ? {} : { when: visibility.when }),
      ...(visibility?.optional === true ? { whenOptional: true as const } : {}),
      ...(this.nullable ? { nullable: true as const } : {}),
    };
  }

  /**
   * Поле требуется, когда видимо: обязательное в схеме или условное без
   * `{ optional: true }`. Одна точка для формы (готовность и очистка) и
   * сервера — вместе с `FieldVisibility.missing`.
   */
  static required(
    shape: Pick<FieldShape, 'optional' | 'when' | 'whenOptional'>,
  ): boolean {
    if (!shape.optional) return true;
    return shape.when !== undefined && shape.whenOptional !== true;
  }

  /**
   * Поле — секрет формы: схема помечена `F.secret` под любой обёрткой, а уже
   * описанное поле читается по своему `secret`. Обход — `SchemaMark('secret')`:
   * метка во вложенной схеме и неразбираемый вид — тоже секрет (при сомнении
   * скрыть). Секрет формы — только `F.secret`; `F.sensitive` — обычное поле
   * формы, значение которого лишь не идёт в лог (`dmg-core` D-86). Одна метка
   * на описание, проверку схемы, поля экрана и форму: смена метки — здесь.
   */
  static secret(source: v.GenericSchema | Pick<FieldShape, 'secret'>): boolean {
    return FieldDescription.isSchema(source)
      ? SECRET.contains(source)
      : source.secret === true;
  }

  /**
   * Условие видимости из данных JSON — метаданных схемы или сохранённого
   * описания поля; неразбираемое значение — `undefined`, без броска. Одна
   * точка чтения условия: описание поля и черновик формы.
   */
  static condition(raw: unknown): FieldCondition | undefined {
    return FieldConditions.parse(raw);
  }

  /**
   * Подпись: смысл поля, затем `v.title` поля и обёрнутой схемы, затем их
   * `description`, затем имя поля. `v.title` — для схем без смысла.
   */
  private label(): string {
    const layers = this.layers();
    return (
      this.meaning.label ??
      FieldDescription.first(layers, v.getTitle) ??
      FieldDescription.first(layers, v.getDescription) ??
      this.name
    );
  }

  /** Подсказка — только из смысла; ключ `hint` чужого `v.metadata` тот же. */
  private hint(): string | undefined {
    return this.meaning.hint;
  }

  /** Условие видимости из метаданных; неразбираемое значение — ключа нет. */
  private visibility(): Visibility | undefined {
    for (const layer of this.layers()) {
      const metadata = v.getMetadata(layer);
      const when = FieldDescription.condition(metadata[FIELD_WHEN_KEY]);
      if (when !== undefined) {
        return { when, optional: metadata[FIELD_WHEN_OPTIONAL_KEY] === true };
      }
    }
    return undefined;
  }

  /** Раскладка «ряд» из метаданных; иное значение — ключа нет. */
  private layout(): FieldLayout | undefined {
    for (const layer of this.layers()) {
      const layout = v.getMetadata(layer)[FIELD_LAYOUT_KEY];
      if (layout === 'row') return layout;
    }
    return undefined;
  }

  /** Длинный текст из метаданных; у вида не `string` не читается. */
  private long(): true | undefined {
    for (const layer of this.layers()) {
      if (v.getMetadata(layer)[FIELD_LONG_KEY] === true) return true;
    }
    return undefined;
  }

  /** Текст с оформлением из метаданных; читается только у строки. */
  private marked(): true | undefined {
    for (const layer of this.layers()) {
      if (v.getMetadata(layer)[FIELD_MARKED_KEY] === true) return true;
    }
    return undefined;
  }

  /** Подпись пропуска из метаданных: внешний слой главнее; не строка — ключа нет. */
  private skip(): string | undefined {
    return FieldDescription.first(this.layers(), (layer) => {
      const skip = v.getMetadata(layer)[FIELD_SKIP_KEY];
      return typeof skip === 'string' && skip.trim() !== '' ? skip : undefined;
    });
  }

  /**
   * Пример из смысла, иначе первый скаляр `v.examples`. У персональных
   * данных примера нет (и значит у секрета): пример видят все каналы.
   */
  private example(): FieldExample | undefined {
    if (SENSITIVE.containsSensitive(this.entry)) return undefined;
    if (this.meaning.example !== undefined) return this.meaning.example;
    const layers = this.layers();
    for (const layer of layers) {
      for (const example of v.getExamples(layer)) {
        if (FieldDescription.isScalar(example)) return example;
      }
    }
    return undefined;
  }

  /** Вид, пределы, варианты и формат даты по схеме без обёртки необязательности. */
  private core(): FieldCore {
    const schema = this.wrapped ?? this.entry;
    switch (schema.type) {
      case 'number':
        return this.limited('number', schema);
      case 'boolean':
        return { kind: 'boolean' };
      case 'picklist':
        return FieldDescription.picklist(schema);
      case 'enum':
        return { kind: 'choice' };
      case 'union':
        return FieldDescription.isLiterals(schema)
          ? { kind: 'choice' }
          : { kind: 'string' };
      case 'array':
        return this.array(schema);
      case 'string': {
        const format = FieldDescription.dateFormat(schema);
        return format === undefined
          ? this.limited('string', schema)
          : { kind: 'date', format };
      }
      default:
        return { kind: 'string' };
    }
  }

  /**
   * Множественный выбор: массив строк или `picklist`. Прочие элементы —
   * прежний откат на строку (его ловит UI-27).
   */
  private array(schema: v.GenericSchema): FieldCore {
    const item = 'item' in schema ? schema.item : undefined;
    if (!FieldDescription.isSchema(item)) return { kind: 'string' };
    const core =
      item.type === 'picklist'
        ? FieldDescription.picklist(item)
        : item.type === 'string'
          ? { kind: 'choices' as const }
          : undefined;
    if (core === undefined) return { kind: 'string' };
    const { kind, limits } = this.limited('choices', schema);
    return {
      kind,
      ...(limits === undefined ? {} : { limits }),
      ...(core.options === undefined ? {} : { options: core.options }),
    };
  }

  /** Формат даты по действиям ISO в pipe строки; у не-даты — `undefined`. */
  private static dateFormat(schema: v.GenericSchema): FieldFormat | undefined {
    for (const { type } of FieldDescription.actionsOf(schema)) {
      const format = DATE_FORMATS[type];
      if (format !== undefined) return format;
    }
    return undefined;
  }

  /** `choice` с вариантами `picklist`; варианты не строки — без списка. */
  private static picklist(schema: object): FieldCore {
    const options = 'options' in schema ? schema.options : undefined;
    if (!Array.isArray(options)) return { kind: 'choice' };
    const strings = options.filter((o) => typeof o === 'string');
    return strings.length === options.length
      ? { kind: 'choice', options: strings }
      : { kind: 'choice' };
  }

  /** Union из одних литералов — выбор из значений. */
  private static isLiterals(schema: object): boolean {
    const options = 'options' in schema ? schema.options : undefined;
    return (
      Array.isArray(options) &&
      options.length > 0 &&
      options.every(
        (o) =>
          typeof o === 'object' &&
          o !== null &&
          'type' in o &&
          o.type === 'literal',
      )
    );
  }

  /** Вид с пределами из pipe схемы; нет пределов — ключа `limits` нет. */
  private limited(
    kind: 'number' | 'string' | 'choices',
    schema: v.GenericSchema,
  ): FieldCore {
    const actions = FieldDescription.actionsOf(schema);
    const limits =
      kind === 'number'
        ? FieldDescription.numberLimits(actions)
        : FieldDescription.lengthLimits(actions);
    return Object.keys(limits).length === 0 ? { kind } : { kind, limits };
  }

  /** `min`, `max` и `integer` по действиям `minValue`, `maxValue`, `integer`; при нескольких — строже. */
  private static numberLimits(actions: readonly PipeAction[]): FieldLimits {
    let min: number | undefined;
    let max: number | undefined;
    let integer = false;
    for (const { type, requirement } of actions) {
      if (type === 'integer') integer = true;
      if (typeof requirement !== 'number') continue;
      if (type === 'min_value') min = FieldDescription.upper(min, requirement);
      if (type === 'max_value') max = FieldDescription.lower(max, requirement);
    }
    return {
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      ...(integer ? { integer } : {}),
    };
  }

  /** `minLength` и `maxLength` по `minLength`, `maxLength`, `length`, `nonEmpty`. */
  private static lengthLimits(actions: readonly PipeAction[]): FieldLimits {
    let minLength: number | undefined;
    let maxLength: number | undefined;
    for (const { type, requirement } of actions) {
      if (type === 'non_empty') {
        minLength = FieldDescription.upper(minLength, 1);
      }
      if (typeof requirement !== 'number') continue;
      if (type === 'min_length' || type === 'length') {
        minLength = FieldDescription.upper(minLength, requirement);
      }
      if (type === 'max_length' || type === 'length') {
        maxLength = FieldDescription.lower(maxLength, requirement);
      }
    }
    return {
      ...(minLength === undefined ? {} : { minLength }),
      ...(maxLength === undefined ? {} : { maxLength }),
    };
  }

  /** Большее из двух; у нижнего предела побеждает строже. */
  private static upper(current: number | undefined, next: number): number {
    return current === undefined ? next : Math.max(current, next);
  }

  /** Меньшее из двух; у верхнего предела побеждает строже. */
  private static lower(current: number | undefined, next: number): number {
    return current === undefined ? next : Math.min(current, next);
  }

  /** Схемы, у которых читаются метаданные: поле, затем обёрнутая. */
  private layers(): readonly v.GenericSchema[] {
    return this.wrapped === undefined
      ? [this.entry]
      : [this.entry, this.wrapped];
  }

  /** Первое найденное чтецом значение по схемам по порядку. */
  private static first(
    layers: readonly v.GenericSchema[],
    read: (schema: v.GenericSchema) => string | undefined,
  ): string | undefined {
    for (const layer of layers) {
      const found = read(layer);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /**
   * Снятие обёрток поля по цепочке: `v.optional(v.nullable(...))` — и
   * необязательное, и допускает `null`.
   */
  private static unwrapOf(entry: v.GenericSchema): Unwrapped {
    let current = entry;
    let optional = false;
    let nullable = false;
    while (FieldDescription.isWrapper(current) && 'wrapped' in current) {
      if (FieldDescription.isOneOf(current.type, OPTIONAL_WRAPPERS)) {
        optional = true;
      }
      if (FieldDescription.isOneOf(current.type, NULL_WRAPPERS)) {
        nullable = true;
      }
      if (!FieldDescription.isSchema(current.wrapped)) break;
      current = current.wrapped;
    }
    return {
      wrapped: current === entry ? undefined : current,
      optional,
      nullable,
    };
  }

  private static isWrapper(schema: v.GenericSchema): boolean {
    return (
      FieldDescription.isOneOf(schema.type, OPTIONAL_WRAPPERS) ||
      FieldDescription.isOneOf(schema.type, NULL_WRAPPERS)
    );
  }

  private static isOneOf(type: string, types: readonly string[]): boolean {
    return types.includes(type);
  }

  private static isSchema(node: unknown): node is v.GenericSchema {
    return (
      typeof node === 'object' &&
      node !== null &&
      'kind' in node &&
      node.kind === 'schema'
    );
  }

  private static isScalar(value: unknown): value is FieldExample {
    return (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    );
  }

  /**
   * Действия проверки схемы в порядке pipe; вложенные pipe раскрываются.
   * Схема без pipe действий не имеет.
   */
  private static actionsOf(schema: object): readonly PipeAction[] {
    const out: PipeAction[] = [];
    if (!('pipe' in schema) || !Array.isArray(schema.pipe)) return out;
    for (const item of schema.pipe) {
      const node: unknown = item;
      if (typeof node !== 'object' || node === null) continue;
      if ('pipe' in node) {
        out.push(...FieldDescription.actionsOf(node));
      } else if (
        'kind' in node &&
        node.kind === 'validation' &&
        'type' in node &&
        typeof node.type === 'string'
      ) {
        out.push({
          type: node.type,
          requirement: 'requirement' in node ? node.requirement : undefined,
        });
      }
    }
    return out;
  }
}
