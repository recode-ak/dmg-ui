import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from '../ui-kinds';

/**
 * UI-09: действие экрана, вариант вклада и действие уведомления вызывают
 * только command UC.
 */
export class InvokesOnlyCommandRule implements GraphRule {
  readonly id = 'UI-09';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const node of reader.nodes(
      UI_NODE_KINDS.action,
      UI_NODE_KINDS.variant,
      UI_NODE_KINDS.notificationAction,
    )) {
      for (const uc of reader.targets(node.id, UI_EDGE_KINDS.invokes)) {
        if (reader.uc(uc)?.type !== 'query') continue;
        found.push(InvokesOnlyCommandRule.line(node.kind, node.id, uc));
      }
    }
    return found;
  }

  private static line(kind: string, id: string, uc: string): string {
    switch (kind) {
      case UI_NODE_KINDS.action:
        return `действие ${id} вызывает query UC ${uc}: чтение — в загрузке экрана`;
      case UI_NODE_KINDS.variant:
        return `вариант ${id} вызывает query UC ${uc}: чтение — в reads вклада`;
      default:
        return `действие уведомления ${id} вызывает query UC ${uc}: чтение — в reads уведомления`;
    }
  }
}
