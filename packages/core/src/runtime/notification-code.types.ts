import type { InputOf, OutputOf } from 'dmg-core';
import type * as v from 'valibot';
import type { NotificationAction } from '../manifest/notification-action';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { Place } from '../screen/action-context.types';
import type { PlugsPort, ReadPort } from '../screen/screen-code.types';

/** Данные уведомления — выход схемы `data`. */
export type NotificationDataOf<D extends AnyNotificationDef> = v.InferOutput<
  D['data']
>;

/**
 * Payload события уведомления — выход схемы `payload` события Def: тип — из
 * контракта `EventDef.make`. Схемой payload в рантайме не проверяется —
 * конверт идёт по шине в процессе, как `EnvelopeOf` `dmg-core`.
 */
export type NotificationPayloadOf<D extends AnyNotificationDef> = v.InferOutput<
  D['event']['payload']
>;

/**
 * Место получателя в контексте `load` (R-69): у уведомления человеку
 * (`from` — `payload` или `query`) — его язык и зона (`place`), у уведомления
 * в место (`from: 'place'`) ключа нет — данные строятся один раз на все места,
 * зону выбирает продукт. `from` не выведен (стёртый Def) — место необязательно.
 */
export type NotificationPlaceOf<D extends AnyNotificationDef> =
  D['recipients'] extends { readonly from: 'place' }
    ? { readonly place?: undefined }
    : D['recipients'] extends { readonly from: 'payload' | 'query' }
      ? { readonly place: Place }
      : { readonly place?: Place };

/**
 * Вход загрузки уведомления: payload события, чтение от имени получателя,
 * место получателя и показ вкладов мест уведомления (`sockets`; места нет —
 * дефект). Показ вклада в уведомлении — без вариантов: действия уведомления
 * свои (D-UI-147).
 */
export type NotificationLoadContext<D extends AnyNotificationDef> = {
  readonly payload: NotificationPayloadOf<D>;
  readonly read: ReadPort<D>;
  readonly plugs: PlugsPort;
} & NotificationPlaceOf<D>;

/**
 * Исполненное действие уведомления для `done` кода: имя действия, вход UC из
 * записи нажатия и выход UC. Объединение по действиям с UC: выход сужается
 * проверкой `action`; у ссылки исполнения нет — её здесь нет.
 */
export type NotificationDone<D extends AnyNotificationDef> = {
  readonly [K in keyof D['actions'] & string]: DoneOf<K, D['actions'][K]>;
}[keyof D['actions'] & string];

/** Исполненное действие `K` по его классу; ссылка — `never`. */
type DoneOf<K extends string, A> =
  A extends NotificationAction<infer U>
    ? {
        readonly action: K;
        readonly input: InputOf<U>;
        readonly output: OutputOf<U>;
      }
    : never;
