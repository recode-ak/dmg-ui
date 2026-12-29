import type { Graph, GraphNode } from 'dmg-core/graph';
import * as v from 'valibot';
import { JsonSchemaView } from './json-schema-view';
import {
  EVENT_KIND,
  EVENT_VIEW,
  MODULE_KIND,
  MODULE_VIEW,
  UC_KIND,
  UC_VIEW,
} from './ui-domain-props';
import type {
  ActionView,
  AppView,
  NotificationActionView,
  NotificationView,
  PlugView,
  RefreshedByView,
  ScreenView,
  SocketView,
  StoryView,
  UcView,
  UiEntry,
  VariantView,
} from './ui-graph-reader.types';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from './ui-kinds';
import { UI_PROPS } from './ui-props';
import type { SectionStory } from './ui-sections.types';

/**
 * Общие запросы правил к графу: узлы видов ядра UI с разобранными свойствами,
 * состав сторис и приложений, UC экрана. Узлы идут в порядке графа (по `id`),
 * поэтому тексты нарушений детерминированы.
 */
export class UiGraphReader {
  constructor(private readonly graph: Graph) {}

  apps(): UiEntry<AppView>[] {
    return this.entries(UI_NODE_KINDS.app, UI_PROPS.uiApp);
  }

  stories(): UiEntry<StoryView>[] {
    return this.entries(UI_NODE_KINDS.story, UI_PROPS.story);
  }

  screens(): UiEntry<ScreenView>[] {
    return this.entries(UI_NODE_KINDS.screen, UI_PROPS.screen);
  }

  notifications(): UiEntry<NotificationView>[] {
    return this.entries(UI_NODE_KINDS.notification, UI_PROPS.notification);
  }

  /**
   * Действия уведомлений (D-UI-147); уведомление — `parent` узла. Свойства —
   * по виду: `{ input, reply }` у действия с UC, `{ link }` у ссылки
   * (D-UI-168).
   */
  notificationActions(): UiEntry<NotificationActionView>[] {
    return this.entries(
      UI_NODE_KINDS.notificationAction,
      UI_PROPS.notificationAction,
    );
  }

  /**
   * Действия экранов и варианты вкладов в порядке графа: у обоих вход,
   * подсказка и подтверждение — правила входа и текстов идут по ним вместе.
   */
  actions(): UiEntry<ActionView | VariantView>[] {
    const found: UiEntry<ActionView | VariantView>[] = [];
    for (const node of this.graph.nodes()) {
      const props =
        node.kind === UI_NODE_KINDS.action
          ? UiGraphReader.parse(UI_PROPS.action, node)
          : node.kind === UI_NODE_KINDS.variant
            ? UiGraphReader.parse(UI_PROPS.variant, node)
            : undefined;
      if (props) found.push({ node, props });
    }
    return found;
  }

  /** Варианты всех вкладов в порядке графа. */
  variants(): UiEntry<VariantView>[] {
    return this.entries(UI_NODE_KINDS.variant, UI_PROPS.variant);
  }

  sockets(): UiEntry<SocketView>[] {
    return this.entries(UI_NODE_KINDS.socket, UI_PROPS.socket);
  }

  plugs(): UiEntry<PlugView>[] {
    return this.entries(UI_NODE_KINDS.plug, UI_PROPS.plug);
  }

  /** `id` места вклада (ребро `plugs`); ребра нет — `undefined`. */
  socketOf(plugId: string): string | undefined {
    return this.targets(plugId, UI_EDGE_KINDS.plugs)[0];
  }

  /** Экраны и уведомления, ставящие место (рёбра `hosts`). */
  hostsOf(socketId: string): string[] {
    return this.sources(socketId, UI_EDGE_KINDS.hosts);
  }

  /** Варианты вклада — узлы `variant` под ним с разобранными свойствами. */
  variantsOf(plugId: string): UiEntry<VariantView>[] {
    const found: UiEntry<VariantView>[] = [];
    for (const node of this.graph.children(plugId)) {
      if (node.kind !== UI_NODE_KINDS.variant) continue;
      const props = UiGraphReader.parse(UI_PROPS.variant, node);
      if (props) found.push({ node, props });
    }
    return found;
  }

  /** Вклады мест экрана: начала рёбер `plugs` к местам его рёбер `hosts`. */
  plugsOf(screenId: string): string[] {
    return this.targets(screenId, UI_EDGE_KINDS.hosts).flatMap((socket) =>
      this.sources(socket, UI_EDGE_KINDS.plugs),
    );
  }

  /** Узлы перечисленных видов в порядке графа. */
  nodes(...kinds: readonly string[]): GraphNode[] {
    return this.graph.nodes().filter((node) => kinds.includes(node.kind));
  }

  /**
   * Уведомление в место (D-UI-143): свойства по схеме и `from: 'place'`.
   * Свойства не по схеме — `false`: правило не бросает.
   */
  isPlaceNotification(id: string): boolean {
    const node = this.graph.node(id);
    if (node?.kind !== UI_NODE_KINDS.notification) return false;
    return (
      UiGraphReader.parse(UI_PROPS.notification, node)?.recipients.from ===
      'place'
    );
  }

  /** `id` концов исходящих рёбер вида `kind`. */
  targets(from: string, kind: string): string[] {
    return this.graph.outgoing(from, kind).map((edge) => edge.to);
  }

  /** `id` начал входящих рёбер вида `kind`. */
  sources(to: string, kind: string): string[] {
    return this.graph.incoming(to, kind).map((edge) => edge.from);
  }

  kindOf(id: string): string | undefined {
    return this.graph.node(id)?.kind;
  }

  /** Экраны сторис. */
  storyScreens(storyId: string): string[] {
    return this.targets(storyId, UI_EDGE_KINDS.includes);
  }

  /** Сторис, включающие экран. */
  storiesOf(screenId: string): string[] {
    return this.sources(screenId, UI_EDGE_KINDS.includes).filter(
      (id) => this.kindOf(id) === UI_NODE_KINDS.story,
    );
  }

  /** Сторис из связей сторис (рёбра `leads`). */
  leadsOf(storyId: string): string[] {
    return this.targets(storyId, UI_EDGE_KINDS.leads);
  }

  /** Свойства сторис по схеме; нет узла, другой вид или свойства не по схеме — `undefined`. */
  story(id: string): StoryView | undefined {
    const node = this.graph.node(id);
    return node?.kind === UI_NODE_KINDS.story
      ? UiGraphReader.parse(UI_PROPS.story, node)
      : undefined;
  }

  /**
   * Свойства уведомления по схеме; нет узла, другой вид или свойства не по
   * схеме — `undefined`.
   */
  notification(id: string): NotificationView | undefined {
    const node = this.graph.node(id);
    return node?.kind === UI_NODE_KINDS.notification
      ? UiGraphReader.parse(UI_PROPS.notification, node)
      : undefined;
  }

  /** `id` стартового экрана сторис; нет узла или свойства не по схеме — `undefined`. */
  startOf(storyId: string): string | undefined {
    const node = this.graph.node(storyId);
    if (node?.kind !== UI_NODE_KINDS.story) return undefined;
    return UiGraphReader.parse(UI_PROPS.story, node)?.start;
  }

  /** Исходы сторис с целями; нет узла или свойства не по схеме — пусто. */
  outcomesOf(storyId: string): StoryView['outcomes'] {
    const node = this.graph.node(storyId);
    if (node?.kind !== UI_NODE_KINDS.story) return [];
    return UiGraphReader.parse(UI_PROPS.story, node)?.outcomes ?? [];
  }

  /** Сторис из связей сторис `storyIds`, чей стартовый экран — `to`. */
  ledTo(storyIds: readonly string[], to: string): string[] {
    return storyIds
      .flatMap((story) => this.leadsOf(story))
      .filter((lead) => this.startOf(lead) === to);
  }

  /**
   * `id` UI-модуля узла набора (экрана, сторис, уведомления) — его `parent`;
   * узла нет (внешний конец) или он не в модуле — `undefined`.
   */
  moduleOf(id: string): string | undefined {
    const parent = this.graph.node(id)?.parent;
    if (parent === undefined) return undefined;
    return this.kindOf(parent) === UI_NODE_KINDS.module ? parent : undefined;
  }

  /** `id` стартовых экранов сторис модуля. */
  moduleStarts(moduleId: string): ReadonlySet<string> {
    const starts = new Set<string>();
    for (const node of this.graph.children(moduleId)) {
      if (node.kind !== UI_NODE_KINDS.story) continue;
      const start = this.startOf(node.id);
      if (start !== undefined) starts.add(start);
    }
    return starts;
  }

  /** Сторис модулей набора с их связями (`leads` и связи вариантов-переходов вкладов мест экранов) — вход `UiSections.ofGraph`. */
  sectionStories(): SectionStory[] {
    const found: SectionStory[] = [];
    for (const node of this.nodes(UI_NODE_KINDS.story)) {
      const module = this.moduleOf(node.id);
      if (module === undefined) continue;
      const variantLeads = this.storyScreens(node.id).flatMap((screen) =>
        this.plugsOf(screen)
          .flatMap((plug) => this.variantsOf(plug))
          .flatMap(({ node: variant }) =>
            this.targets(variant.id, UI_EDGE_KINDS.leadsTo).flatMap((to) =>
              this.variantLeads(variant.id, to),
            ),
          ),
      );
      found.push({
        id: node.id,
        module,
        leads: [...new Set([...this.leadsOf(node.id), ...variantLeads])],
      });
    }
    return found;
  }

  /** Сторис приложения UI. */
  appStories(appId: string): string[] {
    return this.appIncludes(appId, UI_NODE_KINDS.story);
  }

  /** Уведомления приложения UI. */
  appNotifications(appId: string): string[] {
    return this.appIncludes(appId, UI_NODE_KINDS.notification);
  }

  /** Экраны сторис приложения UI. */
  appScreens(appId: string): Set<string> {
    return new Set(
      this.appStories(appId).flatMap((story) => this.storyScreens(story)),
    );
  }

  /** Узлы из набора `ids` в порядке графа. */
  inGraphOrder(ids: ReadonlySet<string>): GraphNode[] {
    return this.graph.nodes().filter((node) => ids.has(node.id));
  }

  /** Свои действия экрана с разобранными свойствами; варианты вкладов — `variantsOf`. */
  actionsOf(screenId: string): UiEntry<ActionView>[] {
    const found: UiEntry<ActionView>[] = [];
    for (const node of this.graph.children(screenId)) {
      if (node.kind !== UI_NODE_KINDS.action) continue;
      const props = UiGraphReader.parse(UI_PROPS.action, node);
      if (props) found.push({ node, props });
    }
    return found;
  }

  /**
   * Переходы экрана: свои действия и варианты вкладов его мест (рёбра
   * `hosts`, `plugs`) — для правил переходов экран-источник варианта —
   * экран места, а не вклад.
   */
  movesOf(screenId: string): UiEntry<ActionView | VariantView>[] {
    return [
      ...this.actionsOf(screenId),
      ...this.plugsOf(screenId).flatMap((plug) => this.variantsOf(plug)),
    ];
  }

  /** `id` UI-модуля вклада варианта; не вариант или вне модуля — `undefined`. */
  variantModule(variantId: string): string | undefined {
    const node = this.graph.node(variantId);
    if (node?.kind !== UI_NODE_KINDS.variant || node.parent === undefined) {
      return undefined;
    }
    return this.moduleOf(node.parent);
  }

  /**
   * Связь варианта-перехода: сторис модуля его вклада, чей старт — `to`.
   * Её объявляет потребитель, сторис сервиса `leads` на неё не нужен (US-2).
   */
  variantLeads(variantId: string, to: string): string[] {
    const module = this.variantModule(variantId);
    if (module === undefined) return [];
    return this.graph
      .children(module)
      .filter(
        (node) =>
          node.kind === UI_NODE_KINDS.story && this.startOf(node.id) === to,
      )
      .map((node) => node.id);
  }

  /** Имена действий экрана: хвост `id` после `id` экрана. */
  actionNames(screenId: string): string[] {
    return this.actionsOf(screenId).map(({ node }) =>
      node.id.slice(screenId.length + 1),
    );
  }

  /**
   * UC экрана: чтение загрузки (своё и вкладов его мест) и вызовы его
   * действий и вариантов вкладов, без повторов.
   */
  ucsOf(screenId: string): string[] {
    const plugs = this.plugsOf(screenId);
    const reads = [screenId, ...plugs].flatMap((id) =>
      this.targets(id, UI_EDGE_KINDS.reads),
    );
    const calls = [
      ...this.actionsOf(screenId),
      ...plugs.flatMap((plug) => this.variantsOf(plug)),
    ].flatMap(({ node }) => this.targets(node.id, UI_EDGE_KINDS.invokes));
    return [...new Set([...reads, ...calls])];
  }

  /** Свойства узла UC; нет узла (внешняя ссылка) — `undefined`. */
  uc(id: string): UcView | undefined {
    const node = this.graph.node(id);
    return node?.kind === UC_KIND
      ? UiGraphReader.parse(UC_VIEW, node)
      : undefined;
  }

  /** Узел — часть внешнего модуля: его договор правит сервис, не приложение. */
  isExternal(id: string): boolean {
    return this.graph
      .ancestors(id)
      .some(
        (node) =>
          node.kind === MODULE_KIND &&
          UiGraphReader.parse(MODULE_VIEW, node)?.external === true,
      );
  }

  /**
   * Имена полей payload события, которые есть у любого его значения (у
   * варианта — общие для всех веток); события нет в графе — `undefined`.
   */
  payloadFields(eventId: string): Set<string> | undefined {
    const payload = this.payloadSchema(eventId);
    return payload && new Set(payload.commonFields());
  }

  /** Схема payload события; события нет в графе — `undefined`. */
  payloadSchema(eventId: string): JsonSchemaView | undefined {
    const node = this.graph.node(eventId);
    if (node?.kind !== EVENT_KIND) return undefined;
    const view = UiGraphReader.parse(EVENT_VIEW, node);
    return view && new JsonSchemaView(view.payload);
  }

  /** Записи перечитывания ребра `refreshedBy`; свойства не по схеме — `undefined`. */
  refreshRecords(from: string, to: string): RefreshedByView | undefined {
    const edge = this.graph
      .outgoing(from, UI_EDGE_KINDS.refreshedBy)
      .find((e) => e.to === to);
    return edge ? UiGraphReader.parse(UI_PROPS.refreshedBy, edge) : undefined;
  }

  /** Поле привязки ребра `catches`; ребра нет или свойств нет — `undefined`. */
  catchField(from: string, to: string): string | undefined {
    return this.catchProps(from, to)?.field;
  }

  /** Ребро `catches` — отказ на форме (D-UI-235). */
  catchForm(from: string, to: string): boolean {
    return this.catchProps(from, to)?.form === true;
  }

  private catchProps(from: string, to: string) {
    const edge = this.graph
      .outgoing(from, UI_EDGE_KINDS.catches)
      .find((e) => e.to === to);
    return edge ? UiGraphReader.parse(UI_PROPS.catchField, edge) : undefined;
  }

  private appIncludes(appId: string, kind: string): string[] {
    return this.targets(appId, UI_EDGE_KINDS.includes).filter(
      (id) => this.kindOf(id) === kind,
    );
  }

  private entries<S extends v.GenericSchema>(
    kind: string,
    schema: S,
  ): UiEntry<v.InferOutput<S>>[] {
    const found: UiEntry<v.InferOutput<S>>[] = [];
    for (const node of this.nodes(kind)) {
      const props = UiGraphReader.parse(schema, node);
      if (props) found.push({ node, props });
    }
    return found;
  }

  /** Свойства по схеме; не по схеме — `undefined` (правило не бросает). */
  private static parse<S extends v.GenericSchema>(
    schema: S,
    holder: { readonly props: unknown },
  ): v.InferOutput<S> | undefined {
    const result = v.safeParse(schema, holder.props);
    return result.success ? result.output : undefined;
  }
}
