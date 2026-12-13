import type { AnyErrorDef, AnyUseCaseDef, DefSpec, DefTexts } from 'dmg-core';
import type * as v from 'valibot';
import type { ActionFieldsSpec, ActionInputOf } from './action-fields.types';
import type { NormalizedSchema } from './normalized.types';
import type { PlugAction } from './plug-action';
import type { PlugDef } from './plug-def';
import type {
  HintText,
  InputSchema,
  ItemTexts,
  NormalizedAction,
  UcOf,
} from './screen-def.types';
import type { AnySocketDef, VariantKind } from './socket-def.types';

/**
 * Ожидаемый отказ варианта-решения: код ошибки UC и текст заметки (с
 * подстановками `{путь}` из данных вклада), которую канал покажет вместо
 * отказа.
 */
export type PlugCatchSpec = {
  readonly error: AnyErrorDef;
  readonly note: string;
};

/**
 * Вариант-решение вклада: подпись и описание, «что будет» (`effect`, с
 * подстановками `{путь}` из данных вклада), command UC владельца вклада,
 * вход (`input` или `fields`), подтверждение, текст заметки после успеха
 * (`done`) и при ожидаемом отказе (`catches[].note`).
 */
export type PressVariantSpec = ItemTexts &
  HintText & {
    readonly effect: string;
    readonly uc: AnyUseCaseDef;
    readonly input?: InputSchema;
    readonly fields?: ActionFieldsSpec;
    readonly confirm?: ItemTexts;
    readonly done?: string;
    readonly catches?: readonly PlugCatchSpec[];
  };

/** Вариант вклада; переход и ссылка — следующие ветви объединения. */
export type VariantSpec = PressVariantSpec;

/**
 * Спека вклада потребителя в место сервиса: место и ключ в нём, чтения кода
 * вклада, схема его данных, тексты по договору места (строка или список
 * строк с подстановками `{путь}` из `data`) и варианты.
 */
export type PlugSpec = DefSpec & {
  readonly socket: AnySocketDef;
  readonly key: string;
  /** Query UC загрузки вклада; что они query — правило графа. */
  readonly reads: readonly AnyUseCaseDef[];
  readonly data: v.GenericSchema;
  readonly texts: Readonly<Record<string, string | readonly string[]>>;
  readonly variants: Readonly<Record<string, VariantSpec>>;
};

/** Действия вариантов вклада по именам вариантов спеки. */
export type PlugVariants<S extends PlugSpec> = {
  readonly [K in keyof S['variants']]: PlugAction<
    ActionInputOf<S['variants'][K]>,
    UcOf<S['variants'][K]>
  >;
};

/**
 * Любой Def вклада — структурно, по публичным членам; схемы, место и
 * варианты — общего вида: схемы valibot инвариантны.
 */
export type AnyPlugDef = {
  readonly [K in Exclude<
    keyof PlugDef,
    'socket' | 'reads' | 'data' | 'variants'
  >]: PlugDef[K];
} & {
  readonly socket: AnySocketDef;
  readonly reads: readonly AnyUseCaseDef[];
  readonly data: v.GenericSchema;
  readonly variants: Readonly<Record<string, PlugAction>>;
};

/**
 * Значение заметки вклада: вклад и вариант действия, исход (`'done'` или
 * код ошибки) и данные показа для подстановок. Идёт в переход `{ to, note }`;
 * вклад и вариант сверяет исполнитель действия.
 */
export type PlugNoteValue = {
  readonly plug: AnyPlugDef;
  readonly variant: string;
  readonly outcome: string;
  readonly data?: unknown;
};

/** Сериализуемая форма ожидаемого отказа варианта: код — строкой. */
export type NormalizedPlugCatch = {
  readonly error: string;
  readonly note: string;
};

/** Сериализуемая форма варианта: действие и поля варианта. */
export type NormalizedVariant = NormalizedAction & {
  readonly variant: string;
  readonly kind: VariantKind;
  readonly effect: string;
  /** Текст заметки после успеха; нет — ключа нет. */
  readonly done?: string;
  /** Ожидаемые отказы; нет — ключа нет. */
  readonly catches?: readonly NormalizedPlugCatch[];
};

/** Сериализуемая форма вклада: место — именем, схема — JSON Schema. */
export type NormalizedPlug = DefTexts & {
  readonly dmg: 'plug';
  readonly visible: boolean;
  readonly socket: string;
  readonly key: string;
  readonly reads: readonly string[];
  readonly data: NormalizedSchema;
  readonly texts: Readonly<Record<string, string | readonly string[]>>;
  readonly variants: readonly NormalizedVariant[];
};
