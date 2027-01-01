import type { Graph } from 'dmg-core/graph';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from 'dmg-ui/graph';
import * as v from 'valibot';
import type {
  PageReaderNode,
  PageRouteNode,
  PageScreenNode,
} from './page-graph-reader.types';
import {
  PAGE_EDGE_KINDS,
  PAGE_NODE_KINDS,
  PAGE_ROUTE_PROPS,
} from './page-kinds';

/** Из свойств узла `screen` правилам нужны только параметры адреса. */
const SCREEN_PROPS = v.looseObject({
  params: v.record(v.string(), v.unknown()),
});

/** Отказ `refresh: { never }` в свойствах узлов `screen` и `plug`. */
const REFRESH_PROPS = v.looseObject({ refreshNever: v.optional(v.string()) });

/** Рёбра домена `dmg-core`: операция → агрегат и операция → событие. */
const TOUCHES = 'touches';
const EMITS = 'emits';

/**
 * Читатель графа для правил PG-03…PG-07 и PG-09: маршруты, экраны и ребро `opens`
 * в порядке узлов графа (канонический порядок платформы). Узел со свойствами не по схеме пропускается молча — его
 * называют PG-01 и правила `dmg-ui`; не бросает.
 */
export class PageGraphReader {
  constructor(private readonly graph: Graph) {}

  /** Маршруты страничного канала с валидными свойствами. */
  routes(): readonly PageRouteNode[] {
    const routes: PageRouteNode[] = [];
    for (const node of this.graph.nodes()) {
      if (node.kind !== PAGE_NODE_KINDS.route) continue;
      const props = v.safeParse(PAGE_ROUTE_PROPS, node.props);
      if (!props.success || node.parent === undefined) continue;
      routes.push({
        id: node.id,
        app: node.parent,
        path: props.output.path,
        entry: props.output.entry,
      });
    }
    return routes;
  }

  /** `id` цели ребра `opens` маршрута `routeId`; нет ребра — `undefined`. Что цель — экран, проверяет вызывающий. */
  opened(routeId: string): string | undefined {
    return this.graph.outgoing(routeId, PAGE_EDGE_KINDS.opens)[0]?.to;
  }

  /**
   * Экраны приложений `apps` (сторис и входы) и вклады в их местах, без
   * повторов, в порядке графа.
   */
  readers(apps: readonly string[]): readonly PageReaderNode[] {
    const screens = this.appScreens(apps);
    const plugs = screens
      .flatMap((screen) => this.targets(screen, UI_EDGE_KINDS.hosts))
      .flatMap((socket) => this.graph.incoming(socket, UI_EDGE_KINDS.plugs))
      .map((edge) => edge.from);
    const ids = new Set([...screens, ...plugs]);
    return this.graph.nodes().flatMap((node): PageReaderNode[] => {
      if (!ids.has(node.id)) return [];
      // `includes` приложения ведёт и к уведомлениям — их экранов нет.
      const kind =
        node.kind === UI_NODE_KINDS.screen
          ? 'screen'
          : node.kind === UI_NODE_KINDS.plug
            ? 'plug'
            : undefined;
      const props = v.safeParse(REFRESH_PROPS, node.props);
      if (kind === undefined || !props.success) return [];
      const declared =
        props.output.refreshNever !== undefined ||
        this.targets(node.id, UI_EDGE_KINDS.refreshedBy).length > 0;
      const reads = this.targets(node.id, UI_EDGE_KINDS.reads);
      return [{ id: node.id, kind, declared, reads }];
    });
  }

  /**
   * `id` экранов приложений `apps` — тех же, что даёт `AppScreens` по Def
   * (D-UI-284): сторис и входы. Возможны повторы.
   */
  private appScreens(apps: readonly string[]): string[] {
    return apps.flatMap((app) => [
      ...this.targets(app, UI_EDGE_KINDS.includes).flatMap((story) =>
        this.targets(story, UI_EDGE_KINDS.includes),
      ),
      ...this.targets(app, UI_EDGE_KINDS.entry),
    ]);
  }

  /** Экраны из `screens()`, входящие хотя бы в одно приложение `apps`. */
  screensOf(apps: readonly string[]): readonly PageScreenNode[] {
    const ids = new Set(this.appScreens(apps));
    return this.screens().filter((screen) => ids.has(screen.id));
  }

  /** `id` агрегатов операции (`touches`). */
  touched(operation: string): readonly string[] {
    return this.targets(operation, TOUCHES);
  }

  /**
   * `id` событий, которые публикуют операции агрегата (UC, реакции, задания),
   * без повторов, в порядке графа.
   */
  changes(aggregate: string): readonly string[] {
    const events = new Set(
      this.graph
        .incoming(aggregate, TOUCHES)
        .flatMap((edge) => this.targets(edge.from, EMITS)),
    );
    return this.graph
      .nodes()
      .map((node) => node.id)
      .filter((id) => events.has(id));
  }

  private targets(from: string, kind: string): string[] {
    return this.graph.outgoing(from, kind).map((edge) => edge.to);
  }

  /** Экраны набора с валидными параметрами; `id` — ровно `<набор>/<модуль>/<экран>`, иной узел `screen` пропускается. */
  screens(): readonly PageScreenNode[] {
    const screens: PageScreenNode[] = [];
    for (const node of this.graph.nodes()) {
      if (node.kind !== UI_NODE_KINDS.screen) continue;
      const props = v.safeParse(SCREEN_PROPS, node.props);
      const parts = node.id.split('/');
      const [, module, name] = parts;
      if (
        !props.success ||
        parts.length !== 3 ||
        module === undefined ||
        name === undefined
      ) {
        continue;
      }
      screens.push({
        id: node.id,
        module,
        name,
        params: props.output.params,
      });
    }
    return screens;
  }
}
