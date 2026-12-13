import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from '../ui-kinds';

/**
 * UI-03: у экрана и цели перехода есть общая сторис, или цель — старт сторис
 * из связей сторис экрана. Исключения для экрана-входа нет (D-UI-96): меню —
 * обычная сторис, переходы в чужие сторис объявлены её связями. Цель
 * варианта-перехода вклада — старт сторис модуля вклада (`variantLeads`):
 * связь объявляет потребитель, сторис экрана места не участвуют (US-2).
 */
export class TransitionOutsideStoryRule implements GraphRule {
  readonly id = 'UI-03';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const edge of graph.edges()) {
      if (edge.kind !== UI_EDGE_KINDS.leadsTo) continue;
      if (reader.kindOf(edge.to) !== UI_NODE_KINDS.screen) continue;
      if (reader.kindOf(edge.from) === UI_NODE_KINDS.variant) {
        if (reader.variantLeads(edge.from, edge.to).length > 0) continue;
        found.push(
          `вариант ${edge.from} ведёт на экран ${edge.to}, который не старт сторис модуля вклада ${reader.variantModule(edge.from) ?? '—'}`,
        );
        continue;
      }
      const source = graph.node(edge.from)?.parent;
      if (source === undefined) continue;
      const stories = reader.storiesOf(source);
      const shared = stories.some((story) =>
        reader.storiesOf(edge.to).includes(story),
      );
      if (shared || reader.ledTo(stories, edge.to).length > 0) continue;
      found.push(
        `действие ${edge.from} ведёт на экран ${edge.to}, с которым у экрана нет общей сторис и который не старт сторис из связей сторис`,
      );
    }
    return found;
  }
}
