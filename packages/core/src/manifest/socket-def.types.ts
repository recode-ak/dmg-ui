import type { DefSpec, DefTexts } from 'dmg-core';
import type * as v from 'valibot';
import type { NormalizedSchema } from './normalized.types';
import type { ItemTexts } from './screen-def.types';
import type { SocketDef } from './socket-def';

/**
 * Текст договора места: подпись и описание — что это за текст для автора
 * вклада; `required` — вклад обязан его дать, `many` — список строк.
 */
export type SocketTextSpec = ItemTexts & {
  readonly required?: true;
  readonly many?: true;
};

/** Вид варианта вклада: решение (`press`), переход (`go`), ссылка (`link`). */
export type VariantKind = 'press' | 'go' | 'link';

/** Именованный вариант договора: вид и обязательность. */
export type SocketVariantSpec = {
  readonly kind: VariantKind;
  readonly required?: true;
};

/**
 * Спека места сервиса: что сервис даёт вкладу (`given`), что берёт от него
 * (`take`), какие тексты и варианты ждёт. `variants: 'any'` — имена
 * вариантов свободные.
 */
export type SocketSpec = DefSpec & {
  readonly given: v.GenericSchema;
  readonly take?: v.GenericSchema;
  readonly texts: Readonly<Record<string, SocketTextSpec>>;
  readonly variants: 'any' | Readonly<Record<string, SocketVariantSpec>>;
};

/** Схема `take` по спеке места; без `take` — `undefined`. */
export type TakeSchemaOf<S extends SocketSpec> = S extends {
  readonly take: infer T extends v.GenericSchema;
}
  ? T
  : undefined;

/**
 * Любой Def места — структурно, по публичным членам; схемы — общего вида:
 * схемы valibot инвариантны, конкретное место иначе к нему не присваивается.
 */
export type AnySocketDef = {
  readonly [K in Exclude<
    keyof SocketDef,
    'given' | 'take' | 'textSpecs' | 'variants'
  >]: SocketDef[K];
} & {
  readonly given: v.GenericSchema;
  readonly take: v.GenericSchema | undefined;
  readonly textSpecs: Readonly<Record<string, SocketTextSpec>>;
  readonly variants: 'any' | Readonly<Record<string, SocketVariantSpec>>;
};

/** Сериализуемая форма текста договора. */
export type NormalizedSocketText = DefTexts & {
  readonly required?: true;
  readonly many?: true;
};

/** Сериализуемая форма именованного варианта договора. */
export type NormalizedSocketVariant = {
  readonly name: string;
  readonly kind: VariantKind;
  readonly required?: true;
};

/** Сериализуемая форма места; без `take` ключа нет. */
export type NormalizedSocket = DefTexts & {
  readonly dmg: 'socket';
  readonly visible: boolean;
  readonly given: NormalizedSchema;
  readonly take?: NormalizedSchema;
  readonly texts: readonly NormalizedSocketText[];
  readonly variants: 'any' | readonly NormalizedSocketVariant[];
};

/**
 * Место вклада на экране или уведомлении: место сервиса и путь через точку
 * в `data` к показу вклада (`PlugShow`) или к списку показов. Вкладов
 * хозяин места не знает — их собирает набор (`UiSetDef.plugsOf`).
 */
export type SocketAtSpec = {
  readonly socket: AnySocketDef;
  readonly at: string;
};

/** Сериализуемая форма места на экране или уведомлении: место — именем. */
export type NormalizedSocketAt = {
  readonly socket: string;
  readonly at: string;
};
