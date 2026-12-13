import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from '../ui-kinds';

/** UI-08: загрузка экрана, уведомление и загрузка вклада читают только query UC. */
export class ReadsOnlyQueryRule implements GraphRule {
  readonly id = 'UI-08';

  private static readonly WHAT: Readonly<Record<string, string>> = {
    [UI_NODE_KINDS.screen]: 'экран',
    [UI_NODE_KINDS.notification]: 'уведомление',
    [UI_NODE_KINDS.plug]: 'вклад',
  };

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    const owners = reader.nodes(
      UI_NODE_KINDS.screen,
      UI_NODE_KINDS.notification,
      UI_NODE_KINDS.plug,
    );
    for (const node of owners) {
      const what = ReadsOnlyQueryRule.WHAT[node.kind];
      for (const uc of reader.targets(node.id, UI_EDGE_KINDS.reads)) {
        if (reader.uc(uc)?.type !== 'command') continue;
        found.push(`${what} ${node.id} читает command UC ${uc}`);
      }
    }
    return found;
  }
}
