import type { Graph, GraphNode, GraphRule } from 'dmg-core/graph';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from 'dmg-ui/graph';
import * as v from 'valibot';
import { MessengerCapabilitiesSchema } from '../../messenger/capabilities-schema';
import type { MessengerCapabilities } from '../../messenger/messenger.types';
import { CHAT_NODE_KINDS } from '../chat-kinds';

/**
 * CH-04 (D-UI-143): уведомление в место (`recipients.from: 'place'`) прямо
 * под приложением UI — только если мессенджер приложения (узел
 * `chatMessenger` под ним) объявляет темы (`community.topic`): иначе
 * `CommunityNotices` писать некуда. Уведомления людей правило не трогает.
 * Свойства не по схеме — молча: `check` не бросает. Текст без данных
 * манифеста (ERR-07).
 */
export class PlaceTopicRule implements GraphRule {
  readonly id = 'CH-04';

  check(graph: Graph): readonly string[] {
    return graph
      .nodes()
      .filter((node) => node.kind === UI_NODE_KINDS.app)
      .flatMap((app) => PlaceTopicRule.app(graph, app));
  }

  /** Нарушения одного приложения: его уведомления в место против его мессенджера. */
  private static app(graph: Graph, app: GraphNode): string[] {
    const children = graph.children(app.id);
    // Уведомления — состав приложения (ребро `includes`), а не структурные дети.
    const places = graph
      .outgoing(app.id, UI_EDGE_KINDS.includes)
      .map((edge) => graph.node(edge.to))
      .filter(
        (node): node is GraphNode =>
          node?.kind === UI_NODE_KINDS.notification &&
          PlaceTopicRule.isPlace(node),
      );
    if (places.length === 0) return [];
    const messenger = children.find(
      (node) => node.kind === CHAT_NODE_KINDS.messenger,
    );
    if (messenger === undefined) {
      return places.map(
        (node) =>
          `приложение ${app.id}: уведомление ${node.id} — в место, а у приложения нет мессенджера`,
      );
    }
    const parsed = v.safeParse(MessengerCapabilitiesSchema, messenger.props);
    if (!parsed.success) return [];
    return PlaceTopicRule.lines(app, places, parsed.output);
  }

  /** Строки о местах, которым мессенджер не умеет писать: по строке на уведомление. */
  private static lines(
    app: GraphNode,
    places: readonly GraphNode[],
    { name, community }: MessengerCapabilities,
  ): string[] {
    if (community.topic !== undefined) return [];
    return places.map(
      (node) =>
        `приложение ${app.id}: уведомление ${node.id} — в место, а мессенджер ${name} не умеет темы`,
    );
  }

  /** Уведомление в место по свойствам узла; свойства не по схеме — `false`. */
  private static isPlace(node: GraphNode): boolean {
    const props = v.safeParse(
      v.looseObject({
        recipients: v.looseObject({ from: v.string() }),
      }),
      node.props,
    );
    return props.success && props.output.recipients.from === 'place';
  }
}
