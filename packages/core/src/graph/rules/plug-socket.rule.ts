import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_NODE_KINDS } from '../ui-kinds';

/**
 * UI-45: у вклада место из набора, стоящее хотя бы на одном экране или
 * уведомлении набора. Набор такой вклад не бросает (`PlugBindings`): вклад
 * «в никуда» виден только графу. Место вне набора — внешний конец ребра `plugs`, его
 * называет и UI-22; здесь — со смыслом для автора вклада.
 * @see ../../../../../docs/reference/rules.md
 */
export class PlugSocketRule implements GraphRule {
  readonly id = 'UI-45';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node } of reader.plugs()) {
      const socket = reader.socketOf(node.id);
      if (socket === undefined) continue;
      if (reader.kindOf(socket) !== UI_NODE_KINDS.socket) {
        found.push(
          `вклад ${node.id}: место «${socket.split('/').at(-1)}» вне набора UI — его не объявил ни один модуль`,
        );
        continue;
      }
      if (reader.hostsOf(socket).length > 0) continue;
      found.push(
        `вклад ${node.id}: место ${socket} не стоит ни на одном экране или уведомлении набора`,
      );
    }
    return found;
  }
}
