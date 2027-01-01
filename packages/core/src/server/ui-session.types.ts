import type { AnyEventDef, Identified } from 'dmg-core';
import type { DeclaredSet } from 'dmg-core/app';
import type { AddressCodec } from '../address/address-codec';
import type { UiIds } from '../address/ui-ids';
import type { CallerSource, ServerContext } from './server.types';
import type { ServerCalls } from './server-calls';
import type { SessionReach } from './session-reach';

/** Что сессии даёт `UiServer`: общие маршруты, кодек, события узлов канала. */
export type UiSessionSpec<U extends Identified> = {
  readonly calls: ServerCalls<U>;
  readonly codec: AddressCodec;
  /** Вклады набора по `id` — для `watchPlug`. */
  readonly ids: UiIds;
  /** Что открыто подпискам — то же, что вызовам. */
  readonly reach: SessionReach;
  readonly listens: ReadonlyMap<string, DeclaredSet<AnyEventDef>>;
  readonly context: ServerContext;
  readonly source: CallerSource<U>;
  /** Источник подписчика событий и записей лога: `ui:<набор>`. */
  readonly name: string;
  /** Сколько выданных сигналов помнить; по умолчанию — 256. */
  readonly issuedLimit?: number;
};
