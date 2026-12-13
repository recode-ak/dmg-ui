import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from '../ui-kinds';

/**
 * UI-12: экран, его действие, вклад и его вариант, уведомление человеку и
 * его действие вызывают только UC для человека (`visible`). Уведомление в место (D-UI-143) читает
 * данные от системы — как узел канала, а не от человека, — и этим правилом
 * не проверяется; действие у него — нарушение UI-42.
 */
export class ScreenUsesHiddenRule implements GraphRule {
  readonly id = 'UI-12';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    // Уведомление узла: у уведомления — его `id`, у действия — `parent`.
    const noticeOf = (node: {
      id: string;
      kind: string;
      parent?: string;
    }): string | undefined =>
      node.kind === UI_NODE_KINDS.notification ? node.id : node.parent;
    const callers = [
      ...reader.nodes(
        UI_NODE_KINDS.screen,
        UI_NODE_KINDS.action,
        UI_NODE_KINDS.plug,
        UI_NODE_KINDS.variant,
      ),
      ...reader
        .nodes(UI_NODE_KINDS.notification, UI_NODE_KINDS.notificationAction)
        .filter((node) => {
          const notice = noticeOf(node);
          return notice === undefined || !reader.isPlaceNotification(notice);
        }),
    ];
    for (const node of callers) {
      const called = [
        ...reader.targets(node.id, UI_EDGE_KINDS.reads),
        ...reader.targets(node.id, UI_EDGE_KINDS.invokes),
      ];
      for (const uc of new Set(called)) {
        if (reader.uc(uc) === undefined || graph.node(uc)?.visible) continue;
        found.push(
          `${node.id} вызывает UC ${uc}, не предназначенный человеку (visible: false)`,
        );
      }
    }
    return found;
  }
}
