import type * as v from 'valibot';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { ActionContext } from './action-context.types';
import type { InputOf, ReadPort, UcInputFor } from './screen-code.types';

/** Данные вклада — выход схемы `data` его Def. */
export type PlugDataOf<P extends AnyPlugDef> = v.InferOutput<P['data']>;

/** Что сервис даёт вкладу — выход схемы `given` места. */
export type GivenOf<P extends AnyPlugDef> = v.InferOutput<P['socket']['given']>;

/** Что сервис берёт от вклада — по схеме `take` места; без `take` — `undefined`. */
export type TakeOf<P extends AnyPlugDef> =
  P['socket']['take'] extends v.GenericSchema
    ? v.InferOutput<P['socket']['take']>
    : undefined;

/** Вход загрузки вклада: что дал сервис, чтение по `reads` вклада и контекст. */
export type PlugLoadContext<P extends AnyPlugDef, S = unknown> = {
  readonly given: GivenOf<P>;
  readonly read: ReadPort<P>;
  readonly context: ActionContext<S>;
};

/**
 * Итог загрузки вклада: данные по схеме вклада и `take` по схеме места
 * (у места без `take` — ключа нет).
 */
export type PlugLoaded<P extends AnyPlugDef> = {
  readonly data: PlugDataOf<P>;
} & (P['socket']['take'] extends v.GenericSchema
  ? { readonly take: TakeOf<P> }
  : { readonly take?: undefined });

/** Вход `command` варианта: данные показа, что дал сервис, вход варианта, контекст. */
export type PlugCommandContext<P extends AnyPlugDef, I, S = unknown> = {
  readonly data: PlugDataOf<P>;
  readonly given: GivenOf<P>;
  readonly input: I;
  readonly context: ActionContext<S>;
};

/** `command` вариантов по именам `variants` Def вклада: вход UC варианта. */
export type PlugCommands<P extends AnyPlugDef, S = unknown> = {
  readonly [K in keyof P['variants']]: (
    ctx: PlugCommandContext<P, InputOf<P['variants'][K]['input']>, S>,
  ) => UcInputFor<P['variants'][K]['uc']>;
};

/** `command` варианта без типа вклада — так её зовёт исполнитель. */
export type ErasedCommand = (
  ctx: PlugCommandContext<AnyPlugDef, unknown, unknown>,
) => unknown;
