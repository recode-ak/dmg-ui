import type { Graph, GraphRule } from 'dmg-core/graph';
import { FAILS_WITH_KIND } from '../ui-domain-props';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-15: ошибка из `catches` экрана объявлена (`failsWith`) хотя бы у одного
 * его UC (с UC вкладов его мест); ошибка из `catches` действия уведомления
 * и варианта вклада — у UC этого действия или варианта.
 */
export class CatchesOfUcRule implements GraphRule {
  readonly id = 'UI-15';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const external = new Set(graph.externals());
    const found: string[] = [];
    const unknown = (id: string, ucs: readonly string[]) => {
      const declared = new Set(
        ucs.flatMap((uc) => reader.targets(uc, FAILS_WITH_KIND)),
      );
      // Внешний конец — узла ошибки в графе нет: базовая ошибка ядра есть у
      // любого UC, а ошибку вне домена ловит UI-22.
      return reader
        .targets(id, UI_EDGE_KINDS.catches)
        .filter((error) => !declared.has(error) && !external.has(error));
    };
    for (const { node } of reader.screens()) {
      for (const error of unknown(node.id, reader.ucsOf(node.id))) {
        found.push(
          `экран ${node.id} перехватывает ${error}, которой нет у его UC`,
        );
      }
    }
    for (const { node } of reader.notificationActions()) {
      const ucs = reader.targets(node.id, UI_EDGE_KINDS.invokes);
      for (const error of unknown(node.id, ucs)) {
        found.push(
          `действие уведомления ${node.id} перехватывает ${error}, которой нет у его UC`,
        );
      }
    }
    for (const { node } of reader.plugs()) {
      for (const { node: variant } of reader.variantsOf(node.id)) {
        const ucs = reader.targets(variant.id, UI_EDGE_KINDS.invokes);
        for (const error of unknown(variant.id, ucs)) {
          found.push(
            `вариант ${variant.id} перехватывает ${error}, которой нет у его UC`,
          );
        }
      }
    }
    return found;
  }
}
