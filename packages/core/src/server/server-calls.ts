import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  type Identified,
  type SerializedResult,
} from 'dmg-core';
import * as v from 'valibot';
import type { UcCause } from '../runtime/ports.types';
import { CodeDefect } from '../screen/code-defect';
import { ClaimedCause, ClientId, loggableId } from './client-input';
import type {
  CallScope,
  CallWarning,
  ServerCallsSpec,
} from './server-calls.types';
import type { KnownNames } from './uc-routes.types';

export type {
  CallScope,
  CallWarning,
  ServerCallsSpec,
} from './server-calls.types';

const UcCallJson = v.object({
  module: ClientId,
  uc: ClientId,
  input: v.unknown(),
});

/**
 * Исполнение `UcCall` на сервере: JSON недоверенный. Форма, причина и
 * длины — по схеме, UC — только по паре `(module, uc)` из объявленного
 * стороной вызова, command по событию не исполняется, след и вызывающий —
 * от стороны вызова (`CallScope`), а не от клиента. Отказ —
 * `SerializedResult`, не бросок.
 */
export class ServerCalls<U extends Identified> {
  constructor(private readonly spec: ServerCallsSpec<U>) {}

  /** Вызов из недоверенного JSON (`UcCall` по замыслу); отказ — не бросок. */
  async call(raw: unknown, scope: CallScope<U>): Promise<SerializedResult> {
    const parsed = v.safeParse(UcCallJson, raw);
    if (!parsed.success) {
      return this.invalid(scope, 'call', 'вызов UC не по схеме');
    }
    const claimed = v.safeParse(ClaimedCause, raw);
    if (!claimed.success) {
      return this.invalid(scope, 'cause', 'причина вызова UC не по схеме');
    }
    const { module: moduleName, uc: name, input } = parsed.output;
    const route = this.spec.routes.route(moduleName, name);
    if (!route.ok) {
      this.undeclared(scope, moduleName, name);
      return ServerCalls.refuse(route.error);
    }
    const { uc, module } = route.value;
    const { requestId, eventId } = claimed.output;
    const cause: UcCause =
      requestId === undefined ? { eventId } : { requestId };
    // Ввод клиента, а не сбой сервера: `warn`, отказ — без подробностей.
    if (uc.type === 'command' && 'eventId' in cause) {
      // Имена прошли маршрут — это имена приложения, а не строки клиента.
      this.warn(scope, 'command UC по событию не исполняется', {
        module: moduleName,
        uc: name,
      });
      return ServerCalls.refuse(CoreErrors.SERVER_INTERNAL.make());
    }
    const trace = scope.trace(cause);
    try {
      const caller = await scope.resolve(trace);
      if (!caller.ok) return ServerCalls.refuse(caller.error);
      return await this.spec.dispatch.dispatch({
        module,
        uc,
        input,
        caller: caller.value,
        trace,
      });
    } catch (error) {
      // Имена прошли маршрут; `correlationId` у запроса — `requestId` клиента.
      if (scope.logs(`сбой вызова UC ${moduleName}/${name}`)) {
        this.spec.logger.error(this.spec.source, 'сбой вызова UC', {
          module: moduleName,
          uc: name,
          correlationId: loggableId(trace.correlationId),
          error: CodeDefect.textOf(error, 'вызов UC'),
        });
      }
      return ServerCalls.refuse(CoreErrors.SERVER_INTERNAL.make());
    }
  }

  /**
   * Объявленное этой стороне чтение. Вид — из описания UC по паре
   * `(module, uc)`; неизвестная операция чтением не считается.
   */
  reads(module: string, uc: string): boolean {
    const route = this.spec.routes.route(module, uc);
    return route.ok && route.value.uc.type === 'query';
  }

  /** UC есть в приложении — забыт в объявлении узла, иначе чужие строки. */
  private undeclared(scope: CallScope<U>, module: string, uc: string): void {
    const names = this.spec.routes.known(module, uc);
    if (names.uc !== undefined) {
      this.warn(scope, 'вызов UC вне объявленного', names);
    } else {
      this.warn(
        scope,
        'вызов UC, неизвестного приложению',
        names.module === undefined ? undefined : names,
      );
    }
  }

  private warn(
    scope: CallScope<U>,
    kind: CallWarning,
    names?: KnownNames,
  ): void {
    if (!scope.logs(kind)) return;
    this.spec.logger.warn(this.spec.source, kind, names);
  }

  private invalid(
    scope: CallScope<U>,
    path: string,
    message: CallWarning,
  ): SerializedResult {
    this.warn(scope, message);
    return ServerCalls.refuse(
      CoreErrors.INPUT_VALIDATION.make({ issues: [{ path, message }] }),
    );
  }

  private static refuse(error: DomainError): SerializedResult {
    return err(ErrorDef.serialize(error));
  }
}
