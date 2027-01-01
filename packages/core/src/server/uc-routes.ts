import {
  type AnyModuleDef,
  CoreErrors,
  type DomainError,
  err,
  ok,
  type Result,
} from 'dmg-core';
import { DefIndex } from 'dmg-core/graph';
import { UiIds } from '../address/ui-ids';
import type { ScreenAction } from '../manifest/screen-action';
import type { ChannelNode } from './server.types';
import type { SessionReach } from './session-reach';
import type {
  KnownNames,
  RouteNode,
  UcRoute,
  UcRoutesSpec,
} from './uc-routes.types';

export type {
  KnownNames,
  RouteNode,
  UcRoute,
  UcRoutesSpec,
} from './uc-routes.types';

/**
 * Маршруты UC стороны вызова: пара `(module, uc)` → Def в объединении
 * объявленного её узлами, модуль — по `DefIndex`. Сессии открыты экраны и
 * узлы канала, уведомителю — уведомления. Один UC из разных узлов — один
 * маршрут. Одноимённые UC одного модуля, UC вне приложения и повтор `id`
 * узла — ошибки сборки, бросок. Лога у маршрутов нет: отказ пишет
 * `ServerCalls`, имена для записи даёт `known` (D-UI-287).
 */
export class UcRoutes {
  /** Маршруты по имени модуля, затем по имени UC. */
  private readonly modules = new Map<string, Map<string, UcRoute>>();
  private readonly ids = new Set<string>();
  private readonly app: readonly AnyModuleDef[];

  private constructor(spec: UcRoutesSpec, nodes: readonly RouteNode[]) {
    this.app = spec.set.app.modules;
    const index = DefIndex.from(this.app);
    for (const node of nodes) this.add(index, node);
  }

  /**
   * Для сессии: у экранов — `reads`, UC действий в наборе (свои и варианты
   * вкладов мест, `UiSetDef.actionsOf`) и `reads` вкладов мест (их зовёт
   * загрузка экрана); UC действий уведомлений (их вызывает человек
   * нажатием, D-UI-147) и `uses` узлов канала. Чьи экраны и уведомления —
   * по `reach`: приложения сервера или всего набора (D-UI-284).
   */
  static forSession(
    spec: UcRoutesSpec,
    channel: readonly ChannelNode[],
    reach: SessionReach,
  ): UcRoutes {
    const ids = new UiIds(spec.set);
    const screens = [...reach.screens].map((screen) => ({
      id: ids.screen(screen),
      uses: [
        ...screen.reads,
        ...Object.values<ScreenAction>(spec.set.actionsOf(screen)).flatMap(
          (action) => action.uc ?? [],
        ),
        ...spec.set.plugsOf(screen).flatMap((plug) => plug.reads),
      ],
    }));
    const notices = reach.notifications.flatMap((def) =>
      Object.values(def.actions).flatMap((action) =>
        // У действия-ссылки UC нет — маршрута тоже (D-UI-168).
        'link' in action
          ? []
          : [
              {
                id: ids.notificationAction(def, action.name),
                uses: [action.uc],
              },
            ],
      ),
    );
    return new UcRoutes(spec, [...screens, ...notices, ...channel]);
  }

  /**
   * Для уведомителя: только чтения — `reads` уведомлений набора и вкладов
   * их мест (их зовёт загрузка уведомления); command по событию сюда не
   * идёт, варианты вкладов в уведомлении не исполняются.
   */
  static forNotifications(spec: UcRoutesSpec): UcRoutes {
    const ids = new UiIds(spec.set);
    const notifications = spec.set.modules.flatMap((module) =>
      (module.notifications ?? []).map((def) => ({
        id: ids.notification(def),
        uses: [
          ...def.reads,
          ...spec.set.plugsOf(def).flatMap((plug) => plug.reads),
        ],
      })),
    );
    return new UcRoutes(spec, notifications);
  }

  /** Маршрут вызова из недоверенного JSON; не объявлено — отказ. */
  route(module: string, uc: string): Result<UcRoute, DomainError> {
    // Карта строится только из объявленного узлами: пары вне него нет,
    // отдельная сверка `DeclaredSet` была бы тавтологией.
    const route = this.modules.get(module)?.get(uc);
    return route === undefined
      ? err(CoreErrors.OPERATION_NOT_FOUND.make({ module, uc }))
      : ok(route);
  }

  /**
   * Имена из недоверенного вызова, известные приложению: модуль — из его
   * модулей, UC — из этого модуля, объявлен он узлом или нет. Незнакомое не
   * возвращается: в лог строки клиента не идут.
   */
  known(module: string, uc: string): KnownNames {
    const found = this.app.find((def) => def.name === module);
    if (found === undefined) return {};
    return found.useCases.some((def) => def.name === uc)
      ? { module, uc }
      : { module };
  }

  private add(index: DefIndex, { id, uses }: RouteNode): void {
    if (this.ids.has(id)) {
      throw new Error(`UcRoutes: повтор узла ${id}`);
    }
    this.ids.add(id);
    for (const uc of uses) {
      const module = index.moduleOf(uc);
      if (module === undefined) {
        throw new Error(`UcRoutes: UC ${uc.name} узла ${id} вне приложения`);
      }
      const byName =
        this.modules.get(module.name) ?? new Map<string, UcRoute>();
      const known = byName.get(uc.name);
      if (known !== undefined && known.uc !== uc) {
        throw new Error(
          `UcRoutes: в модуле ${module.name} два UC с именем ${uc.name}`,
        );
      }
      byName.set(uc.name, { uc, module });
      this.modules.set(module.name, byName);
    }
  }
}
