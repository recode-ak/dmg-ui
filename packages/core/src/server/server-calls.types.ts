import type { Caller, DomainError, Identified, Result, Trace } from 'dmg-core';
import type { Logger } from 'dmg-core/app';
import type { UcCause } from '../runtime/ports.types';
import type { UcRoutes } from './uc-routes';
import type { UcDispatch } from './ucs-dispatch.types';

/**
 * Сторона вызова: след по причине из `UcCall`, прошедшей схему, и
 * вызывающий по этому следу. `logs` — писать ли отказ или сбой с этим
 * ключом: сторона, чей вход присылает посторонний, отвечает «да» раз на ключ,
 * иначе он заливает лог (D-UI-287). Ключи — из текстов записей и имён
 * приложения, их конечное число.
 */
export type CallScope<U extends Identified> = {
  trace(cause: UcCause): Trace;
  resolve(trace: Trace): Promise<Result<Caller<U>, DomainError>>;
  logs(key: string): boolean;
};

/** Виды `warn` отказа вызова: текст записи без данных клиента. */
export type CallWarning =
  | 'вызов UC не по схеме'
  | 'причина вызова UC не по схеме'
  | 'вызов UC вне объявленного'
  | 'вызов UC, неизвестного приложению'
  | 'command UC по событию не исполняется';

export type ServerCallsSpec<U extends Identified> = {
  readonly routes: UcRoutes;
  readonly dispatch: UcDispatch<U>;
  readonly logger: Logger;
  readonly source: string;
};
