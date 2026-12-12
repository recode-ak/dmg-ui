import type * as v from 'valibot';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { ReadPort } from '../screen/screen-code.types';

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

/** Вход загрузки уведомления: payload события и чтение от имени получателя. */
export type NotificationLoadContext<D extends AnyNotificationDef> = {
  readonly payload: NotificationPayloadOf<D>;
  readonly read: ReadPort<D>;
};
