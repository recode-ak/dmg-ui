import type { AnyErrorDef, AnyUseCaseDef, DefSpec, DefTexts } from 'dmg-core';
import type * as v from 'valibot';
import type { ActionFieldsSpec, ActionInputOf } from './action-fields.types';
import type { NormalizedSchema } from './normalized.types';
import type { PlugAction } from './plug-action';
import type { PlugDef } from './plug-def';
import type { PlugTextTemplate } from './plug-text.types';
import type {
  AnyScreenDef,
  HintText,
  InputSchema,
  ItemTexts,
  NormalizedAction,
  NormalizedRefresh,
  RefreshDeclSpec,
  RepeatSpec,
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

/** Ключи решения: у перехода и ссылки их нет (бросок конструктора). */
type NoPressKeys = {
  readonly uc?: never;
  readonly fields?: never;
  readonly done?: never;
  readonly catches?: never;
  readonly repeat?: never;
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
    /** Повтор безвреден (D-UI-292), как у действия экрана. */
    readonly repeat?: RepeatSpec;
    readonly to?: never;
    readonly link?: never;
  };

/**
 * Вариант-переход вклада: экраны, куда он ведёт (`to` — thunk, как у
 * действия экрана), «что будет», вход и подтверждение — как у перехода
 * экрана без UC. Адрес даёт код вклада (`PlugCode.go`); цель вне `to` —
 * дефект, как у экрана. UC, `fields` и заметок нет — бросок конструктора.
 */
export type GoVariantSpec = ItemTexts &
  HintText &
  NoPressKeys & {
    readonly effect: string;
    readonly to: () => readonly AnyScreenDef[];
    readonly input?: InputSchema;
    readonly confirm?: ItemTexts;
    readonly link?: never;
  };

/**
 * Вариант-ссылка вклада (D-UI-168): путь через точку к строковому полю
 * данных вклада с адресом и «что будет». Исполнения и шага кода нет; вход,
 * подтверждение, переход, UC и заметки — бросок конструктора.
 */
export type LinkVariantSpec = ItemTexts &
  HintText &
  NoPressKeys & {
    readonly effect: string;
    readonly link: string;
    readonly to?: never;
    readonly input?: never;
    readonly confirm?: never;
  };

/** Вариант вклада: решение, переход или ссылка — вид по ключам спеки. */
export type VariantSpec = PressVariantSpec | GoVariantSpec | LinkVariantSpec;

/** Вид варианта по его спеке: с `to` — переход, с `link` — ссылка, иначе — решение. */
export type VariantKindOf<V> = V extends { readonly to: unknown }
  ? 'go'
  : V extends { readonly link: string }
    ? 'link'
    : 'press';

/** Экраны `to` варианта-перехода по его спеке; у прочих — `never`. */
export type GoTargetOf<V> = V extends {
  readonly to: () => readonly (infer T extends AnyScreenDef)[];
}
  ? T
  : never;

/**
 * Пример вклада: части показа — `given` места, `data` вклада, `take` места
 * (D-UI-205). Превью ставит показ по примеру в пример хозяина места;
 * соответствие схемам проверяет правило графа (UI-20), а не конструктор.
 */
export type PlugExampleSpec = ItemTexts & {
  readonly given: unknown;
  readonly data: unknown;
  readonly take?: unknown;
};

/**
 * Спека вклада потребителя в место сервиса: место и ключ в нём, чтения кода
 * вклада, схема его данных, тексты по договору места (строка или список
 * строк с подстановками `{путь}` из `data`; строка — шаблон или ветка по
 * данным, R-63) и варианты.
 */
export type PlugSpec = DefSpec & {
  readonly socket: AnySocketDef;
  readonly key: string;
  /** Query UC загрузки вклада; что они query — правило графа. */
  readonly reads: readonly AnyUseCaseDef[];
  readonly data: v.GenericSchema;
  /** Строка — шаблон или ветка (R-63); у текста `many` — список строк. */
  readonly texts: Readonly<Record<string, PlugTextTemplate>>;
  readonly variants: Readonly<Record<string, VariantSpec>>;
  /** Примеры показа вклада для превью экрана хозяина места (D-UI-205). */
  readonly examples?: Readonly<Record<string, PlugExampleSpec>>;
  /**
   * События, по которым экран с этим вкладом перечитывается: `params` —
   * поле `given` места → поле payload; `subject` и `any` — как у экрана.
   * Отказ — `{ never: 'почему' }`.
   */
  readonly refresh?: RefreshDeclSpec;
};

/** Действия вариантов вклада по именам вариантов спеки. */
export type PlugVariants<S extends PlugSpec> = {
  readonly [K in keyof S['variants']]: PlugAction<
    ActionInputOf<S['variants'][K]>,
    UcOf<S['variants'][K]>,
    VariantKindOf<S['variants'][K]>,
    GoTargetOf<S['variants'][K]>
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
  readonly texts: Readonly<Record<string, PlugTextTemplate>>;
  readonly variants: readonly NormalizedVariant[];
  /** Имена примеров вклада. */
  readonly examples: readonly string[];
  /** События перечитывания; нет — ключа нет. */
  readonly refresh?: readonly NormalizedRefresh[];
  /** Почему вклад сам не обновляется; без отказа ключа нет. */
  readonly refreshNever?: string;
};
