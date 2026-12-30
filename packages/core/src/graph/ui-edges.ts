import type {
  AnyDomainRule,
  AnyErrorDef,
  AnyEventDef,
  AnyUseCaseDef,
} from 'dmg-core';
import { DomainIds, type GraphEdgeInput } from 'dmg-core/graph';
import type { UiIds } from '../address/ui-ids';
import type { UiTarget } from '../address/ui-ids.types';
import { AppReach } from '../manifest/app-reach';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { PlugAction } from '../manifest/plug-action';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { RefreshOn } from '../manifest/refresh-on';
import type { ScreenAction } from '../manifest/screen-action';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { SocketAtSpec } from '../manifest/socket-def.types';
import type { AnyStoryDef, OutcomeSpec } from '../manifest/story-def.types';
import type { AnyUiAppDef } from '../manifest/ui-app-def.types';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import { OutcomeTarget } from './outcome-target';
import { UI_EDGE_KINDS } from './ui-kinds';
import type {
  UiHostsProps,
  UiRefreshedByProps,
  UiRefreshRecordProps,
} from './ui-props.types';

/**
 * Рёбра графа по Def набора UI и приложений UI. Концы — через `UiIds` и
 * `DomainIds`, а не по именам; одно ребро на тройку `(kind, from, to)`.
 */
export class UiEdges {
  private readonly domain: DomainIds;

  constructor(
    private readonly set: AnyUiSetDef,
    private readonly apps: readonly AnyUiAppDef[],
    private readonly ids: UiIds,
  ) {
    this.domain = new DomainIds(set.app);
  }

  list(): GraphEdgeInput[] {
    const known = new Map<string, GraphEdgeInput>();
    const put = (edge: GraphEdgeInput) => {
      known.set(`${edge.kind} ${edge.from} ${edge.to}`, edge);
    };
    for (const module of this.set.modules) {
      for (const story of module.stories) this.storyEdges(story).forEach(put);
      for (const screen of module.screens) {
        this.screenEdges(screen).forEach(put);
      }
      for (const notification of module.notifications ?? []) {
        this.notificationEdges(notification).forEach(put);
      }
      for (const plug of module.plugs) this.plugEdges(plug).forEach(put);
    }
    for (const app of this.apps) this.appEdges(app).forEach(put);
    return [...known.values()];
  }

  /**
   * Экраны сторис, связи с другими сторис, доменные правила и экраны целей
   * исходов-адресов (`redirects`).
   */
  private storyEdges(story: AnyStoryDef): GraphEdgeInput[] {
    const from = this.ids.story(story);
    return [
      ...story.screens.map((screen) => this.edge('includes', from, screen)),
      ...story.leads().map((lead) => this.edge('leads', from, lead)),
      ...story.rules.map((rule) => this.rule(from, rule)),
      ...Object.values<OutcomeSpec>(story.outcomes).flatMap((outcome) => {
        const screen = OutcomeTarget.screenOf(outcome.after);
        return screen === undefined
          ? []
          : [this.edge('redirects', from, screen)];
      }),
    ];
  }

  /** Состав приложения; `omits` — сторис из связей, не вошедшие в него. */
  private appEdges(app: AnyUiAppDef): GraphEdgeInput[] {
    const from = this.ids.app(app);
    return [
      ...app.stories.map((story) => this.edge('includes', from, story)),
      ...AppReach.of(app)
        .omitted()
        .map((story) => this.edge('omits', from, story)),
      ...app.notifications.map((n) => this.edge('includes', from, n)),
      ...Object.values(app.entries).map((entry) =>
        this.edge('entry', from, entry.address.screen),
      ),
    ];
  }

  private screenEdges(screen: AnyScreenDef): GraphEdgeInput[] {
    const from = this.ids.screen(screen);
    const edges: GraphEdgeInput[] = [
      ...screen.reads.map((uc) => this.operation('reads', from, uc)),
      ...screen.catches.map((error) => this.catchEdge(from, screen, error)),
      ...this.refreshEdges(from, screen.refresh),
      ...this.hostsEdges(from, screen.sockets),
    ];
    for (const action of Object.values<ScreenAction>(screen.actions)) {
      edges.push(...this.actionEdges(screen, action));
    }
    return edges;
  }

  private actionEdges(
    screen: AnyScreenDef,
    action: ScreenAction,
  ): GraphEdgeInput[] {
    const from = this.ids.action(screen, action.name);
    return [
      ...(action.uc ? [this.operation('invokes', from, action.uc)] : []),
      ...action.targets().map((to) => this.edge('leadsTo', from, to)),
    ];
  }

  /**
   * Вклад → место (`plugs`), чтения и события перечитывания вклада; вариант → UC (`invokes`),
   * перехваченные коды (`catches`) и экраны перехода (`leadsTo`) — от узла
   * варианта под вкладом.
   */
  private plugEdges(plug: AnyPlugDef): GraphEdgeInput[] {
    const from = this.ids.plug(plug);
    return [
      this.edge('plugs', from, plug.socket),
      ...plug.reads.map((uc) => this.operation('reads', from, uc)),
      ...this.refreshEdges(from, plug.refresh),
      ...Object.values<PlugAction>(plug.variants).flatMap((action) => {
        const node = this.ids.variant(plug, action.variant);
        return [
          ...(action.uc ? [this.operation('invokes', node, action.uc)] : []),
          ...action.catches.map(({ error }) => this.error(node, error)),
          ...action.targets().map((to) => this.edge('leadsTo', node, to)),
        ];
      }),
    ];
  }

  private notificationEdges(
    notification: AnyNotificationDef,
  ): GraphEdgeInput[] {
    const from = this.ids.notification(notification);
    return [
      ...notification.reads.map((uc) => this.operation('reads', from, uc)),
      ...(notification.recipients.from === 'payload'
        ? []
        : [this.operation('recipients', from, notification.recipients.uc)]),
      this.event('notifiedBy', from, notification.event),
      ...notification.links().map((to) => this.edge('links', from, to)),
      ...this.hostsEdges(from, notification.sockets),
      ...Object.values(notification.actions).flatMap((action) => {
        // У действия-ссылки нет ни UC, ни перехватов (D-UI-168).
        if ('link' in action) return [];
        const node = this.ids.notificationAction(notification, action.name);
        return [
          this.operation('invokes', node, action.uc),
          ...action.catches.map((error) => this.error(node, error)),
        ];
      }),
    ];
  }

  /** Экран или уведомление → место (`hosts`), путь `at` — в свойствах. */
  private hostsEdges(
    from: string,
    sockets: readonly SocketAtSpec[],
  ): GraphEdgeInput[] {
    return sockets.map(({ socket, at }) => {
      const props: UiHostsProps = { at };
      return { ...this.edge('hosts', from, socket), props };
    });
  }

  /** Записи одного события экрана или вклада собираются в одно ребро со списком. */
  private refreshEdges(
    from: string,
    refresh: readonly RefreshOn[],
  ): GraphEdgeInput[] {
    const byEvent = new Map<string, UiRefreshRecordProps[]>();
    for (const record of refresh) {
      const to = this.domain.event(record.event);
      const records = byEvent.get(to) ?? [];
      records.push({
        params: record.params,
        ...(record.subject === undefined ? {} : { subject: record.subject }),
        any: record.any,
      });
      byEvent.set(to, records);
    }
    return [...byEvent].map(([to, records]) => {
      const props: UiRefreshedByProps = { records };
      return { kind: UI_EDGE_KINDS.refreshedBy, from, to, props };
    });
  }

  private edge(
    kind: keyof typeof UI_EDGE_KINDS,
    from: string,
    def: UiTarget,
  ): GraphEdgeInput {
    return { kind: UI_EDGE_KINDS[kind], from, to: this.ids.target(def) };
  }

  private operation(
    kind: keyof typeof UI_EDGE_KINDS,
    from: string,
    uc: AnyUseCaseDef,
  ): GraphEdgeInput {
    return { kind: UI_EDGE_KINDS[kind], from, to: this.domain.operation(uc) };
  }

  private event(
    kind: keyof typeof UI_EDGE_KINDS,
    from: string,
    event: AnyEventDef,
  ): GraphEdgeInput {
    return { kind: UI_EDGE_KINDS[kind], from, to: this.domain.event(event) };
  }

  private rule(from: string, rule: AnyDomainRule): GraphEdgeInput {
    return {
      kind: UI_EDGE_KINDS.requires,
      from,
      to: this.domain.rule(rule),
    };
  }

  private error(from: string, error: AnyErrorDef): GraphEdgeInput {
    return {
      kind: UI_EDGE_KINDS.catches,
      from,
      to: this.domain.error(error),
    };
  }

  /**
   * Ребро `catches`; у кода с полем — `props.field`, у кода на форме —
   * `props.form`, иначе свойств нет.
   */
  private catchEdge(
    from: string,
    screen: AnyScreenDef,
    error: AnyErrorDef,
  ): GraphEdgeInput {
    const edge = this.error(from, error);
    if (screen.catchForms.has(error.code)) {
      return { ...edge, props: { form: true } };
    }
    const field = screen.catchFields[error.code];
    return field === undefined ? edge : { ...edge, props: { field } };
  }
}
