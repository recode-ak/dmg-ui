import type { Identified } from 'dmg-core';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import type { ServerContext } from './server.types';
import type { UcDispatch } from './ucs-dispatch.types';

/** Сборка `RecipientList`: набор UI, бэкенд вызова, лог и его источник. */
export type RecipientListSpec<U extends Identified> = {
  readonly set: AnyUiSetDef;
  readonly dispatch: UcDispatch<U>;
  readonly logger: ServerContext['logger'];
  /** Источник записей лога (имя приложения UI). */
  readonly source: string;
};
