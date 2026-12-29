import type { DomainError, Err } from 'dmg-core';
import type * as v from 'valibot';
import type { Address } from '../address/address';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { ActionContext, Place } from './action-context.types';
import type { Availability } from './availability';
import type {
  FieldChoices,
  FieldValues,
  InputOf,
  ReadPort,
  UcInputFor,
} from './screen-code.types';

/** Данные вклада — выход схемы `data` его Def. */
export type PlugDataOf<P extends AnyPlugDef> = v.InferOutput<P['data']>;

/** Что сервис даёт вкладу — выход схемы `given` места. */
export type GivenOf<P extends AnyPlugDef> = v.InferOutput<P['socket']['given']>;

/** Что сервис берёт от вклада — по схеме `take` места; без `take` — `undefined`. */
export type TakeOf<P extends AnyPlugDef> =
  P['socket']['take'] extends v.GenericSchema
    ? v.InferOutput<P['socket']['take']>
    : undefined;

/** Вход загрузки вклада на экране сервиса: контекст личности вида обязателен. */
export type PlugScreenLoadContext<P extends AnyPlugDef, S = unknown> = {
  readonly host: 'screen';
  readonly given: GivenOf<P>;
  readonly read: ReadPort<P>;
  readonly context: ActionContext<S>;
};

/**
 * Вход загрузки вклада в уведомлении сервиса: контекста личности (субъекта)
 * нет — данные уведомления читаются на сервере от имени получателя. `place` —
 * место человека-получателя (язык, зона); у уведомления в место его нет (R-69).
 */
export type PlugNoticeLoadContext<P extends AnyPlugDef> = {
  readonly host: 'notification';
  readonly given: GivenOf<P>;
  readonly read: ReadPort<P>;
  readonly context?: undefined;
  readonly place?: Place;
};

/**
 * Вход загрузки вклада: что дал сервис и чтение по `reads` вклада; хозяин
 * места (`host`) сужает тип — контекст личности есть только на экране.
 */
export type PlugLoadContext<P extends AnyPlugDef, S = unknown> =
  | PlugScreenLoadContext<P, S>
  | PlugNoticeLoadContext<P>;

/**
 * Итог загрузки вклада: данные по схеме вклада и `take` по схеме места
 * (у места без `take` — ключа нет).
 */
export type PlugLoaded<P extends AnyPlugDef> = {
  readonly data: PlugDataOf<P>;
} & (P['socket']['take'] extends v.GenericSchema
  ? { readonly take: TakeOf<P> }
  : { readonly take?: undefined });

/**
 * Ответ загрузки вклада: данные показа, отказ чтения (`err`, D-UI-247) или
 * `undefined` — дела нет.
 */
export type PlugAnswer<P extends AnyPlugDef> =
  | PlugLoaded<P>
  | Err<DomainError>
  | undefined;

/** Вход `command` варианта: данные показа, что дал сервис, вход варианта, контекст. */
export type PlugCommandContext<P extends AnyPlugDef, I, S = unknown> = {
  readonly data: PlugDataOf<P>;
  readonly given: GivenOf<P>;
  readonly input: I;
  readonly context: ActionContext<S>;
};

/** Имена вариантов Def вклада вида `K`. */
type VariantNames<P extends AnyPlugDef, K> = {
  [N in keyof P['variants']]: P['variants'][N]['kind'] extends K ? N : never;
}[keyof P['variants']];

/** `command` вариантов-решений по именам `variants` Def вклада: вход UC варианта. */
export type PlugCommands<P extends AnyPlugDef, S = unknown> = {
  readonly [K in VariantNames<P, 'press'>]: (
    ctx: PlugCommandContext<P, InputOf<P['variants'][K]['input']>, S>,
  ) => UcInputFor<P['variants'][K]['uc']>;
};

/**
 * Вход кода варианта по показу вклада: данные показа, что дал сервис, и
 * контекст — для доступности, вариантов значений и начальных значений.
 */
export type PlugViewContext<P extends AnyPlugDef, S = unknown> = {
  readonly data: PlugDataOf<P>;
  readonly given: GivenOf<P>;
  readonly context: ActionContext<S>;
};

/** Вход адреса варианта-перехода: показ вклада и вход варианта. */
export type PlugGoContext<
  P extends AnyPlugDef,
  I,
  S = unknown,
> = PlugViewContext<P, S> & {
  readonly input: I;
};

/**
 * Адреса вариантов-переходов по их именам: экран — из `to` варианта (цель
 * вне `to` в рантайме — дефект, как у экрана).
 */
export type PlugGoes<P extends AnyPlugDef, S = unknown> = {
  readonly [K in VariantNames<P, 'go'>]: (
    ctx: PlugGoContext<P, InputOf<P['variants'][K]['input']>, S>,
  ) => Address<ReturnType<P['variants'][K]['targets']>[number]>;
};

/** Доступность вариантов по именам `variants` Def вклада. */
export type PlugAvailabilityFns<P extends AnyPlugDef, S = unknown> = {
  readonly [K in keyof P['variants']]: (
    ctx: PlugViewContext<P, S>,
  ) => Availability;
};

/** Варианты значений полей входа по именам вариантов. */
export type PlugChoicesFns<P extends AnyPlugDef, S = unknown> = {
  readonly [K in keyof P['variants']]: (
    ctx: PlugViewContext<P, S>,
  ) => FieldChoices;
};

/** Начальные значения полей входа по именам вариантов. */
export type PlugDefaultsFns<P extends AnyPlugDef, S = unknown> = {
  readonly [K in keyof P['variants']]: (
    ctx: PlugViewContext<P, S>,
  ) => FieldValues;
};

/** `command` варианта без типа вклада — так её зовёт исполнитель. */
export type ErasedCommand = (
  ctx: PlugCommandContext<AnyPlugDef, unknown, unknown>,
) => unknown;

/** Адрес варианта-перехода без типа вклада. */
export type ErasedGo = (
  ctx: PlugGoContext<AnyPlugDef, unknown, unknown>,
) => unknown;

/** Функция кода по показу без типа вклада: доступность, варианты, значения. */
export type ErasedViewFn<R> = (ctx: PlugViewContext<AnyPlugDef, unknown>) => R;
