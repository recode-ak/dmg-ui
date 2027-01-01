import type { AnyEventDef, Identified } from 'dmg-core';
import { DeclaredSet } from 'dmg-core/app';
import { AddressCodec } from '../address/address-codec';
import { UiIds } from '../address/ui-ids';
import type { AnyUiAppDef } from '../manifest/ui-app-def.types';
import type { CallerSource, UiServerSpec } from './server.types';
import { ServerCalls } from './server-calls';
import { SessionReach } from './session-reach';
import { UcRoutes } from './uc-routes';
import { UiSession } from './ui-session';

/**
 * Сервер UI одного набора: маршруты UC узлов, бэкенд вызова и шина.
 * Собирается один раз; на каждую личность канала — `session(source)`. С
 * `app` вызовы и подписки сессий — только этого приложения (D-UI-284); один
 * сервер — одно приложение. Приложение другого набора — бросок.
 */
export class UiServer<U extends Identified> {
  /** Приложение сервера; без него открыт весь набор. */
  readonly app: AnyUiAppDef | undefined;
  private readonly reach: SessionReach;
  private readonly spec: UiServerSpec<U>;
  private readonly calls: ServerCalls<U>;
  private readonly codec: AddressCodec;
  private readonly ids: UiIds;
  private readonly listens: ReadonlyMap<string, DeclaredSet<AnyEventDef>>;
  private readonly name: string;

  constructor(spec: UiServerSpec<U>) {
    const nodes = spec.nodes ?? [];
    this.spec = spec;
    this.app = spec.app;
    this.reach = SessionReach.of(spec.set, spec.app);
    this.name = `ui:${spec.set.name}`;
    const { logger } = spec.context;
    const routes = UcRoutes.forSession(
      { set: spec.set, logger, source: this.name },
      nodes,
      this.reach,
    );
    this.calls = new ServerCalls({
      routes,
      dispatch: spec.dispatch,
      logger,
      source: this.name,
    });
    this.codec = new AddressCodec(spec.set);
    this.ids = new UiIds(spec.set);
    this.listens = new Map(
      nodes.map((node) => [node.id, new DeclaredSet(node.listens)]),
    );
  }

  /** Сессия личности канала: её порты отдаются исполнителю экранов. */
  session(source: CallerSource<U>): UiSession<U> {
    return new UiSession({
      calls: this.calls,
      codec: this.codec,
      ids: this.ids,
      reach: this.reach,
      listens: this.listens,
      context: this.spec.context,
      source,
      name: this.name,
    });
  }
}
