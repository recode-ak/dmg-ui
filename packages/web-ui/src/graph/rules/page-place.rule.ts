import type { Graph, GraphRule } from 'dmg-core/graph';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from 'dmg-ui/graph';
import * as v from 'valibot';

/**
 * PG-08 (D-UI-143): в приложении страничного канала уведомлений в место
 * (`recipients.from: 'place'`) нет — страница не пишет в тему сообщества, а
 * `UiNotifier` приложения без порта мест бросил бы при сборке; граф ловит это
 * раньше. Правило смотрит только приложения поставщика: уведомления других
 * каналов не его дело. Свойства не по схеме — молча; текст без данных
 * манифеста (ERR-07).
 */
export class PagePlaceRule implements GraphRule {
  readonly id = 'PG-08';

  constructor(private readonly apps: readonly string[]) {}

  check(graph: Graph): readonly string[] {
    return this.apps.flatMap((app) => PagePlaceRule.app(graph, app));
  }

  /** Строки одного приложения: по строке на уведомление в место. */
  private static app(graph: Graph, app: string): string[] {
    return graph
      .outgoing(app, UI_EDGE_KINDS.includes)
      .map((edge) => graph.node(edge.to))
      .filter(
        (node): node is NonNullable<typeof node> =>
          node !== undefined &&
          node.kind === UI_NODE_KINDS.notification &&
          PagePlaceRule.isPlace(node),
      )
      .map(
        (node) =>
          `приложение ${app}: уведомление ${node.id} — в место, а страничный канал мест не имеет`,
      );
  }

  /** Уведомление в место по свойствам узла; свойства не по схеме — `false`. */
  private static isPlace(node: { readonly props: unknown }): boolean {
    const props = v.safeParse(
      v.looseObject({
        recipients: v.looseObject({ from: v.string() }),
      }),
      node.props,
    );
    return props.success && props.output.recipients.from === 'place';
  }
}
