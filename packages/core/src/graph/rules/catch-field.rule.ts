import type { Graph, GraphRule } from 'dmg-core/graph';
import { JsonSchemaView } from '../json-schema-view';
import { FAILS_WITH_KIND } from '../ui-domain-props';
import { UiGraphReader } from '../ui-graph-reader';
import type { ActionView, UiEntry } from '../ui-graph-reader.types';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-39 (D-UI-135): поле, к которому экран привязал перехваченную ошибку,
 * есть во входе действия с этой ошибкой — иначе отказ некуда положить и
 * человек его не исправит. Для ошибки вне домена (базовая ошибка ядра)
 * хватает любого действия экрана с UC: объявить её вправе каждый UC.
 * Для кода на форме (D-UI-235) так же нужно действие с формой и этим UC.
 */
export class CatchFieldRule implements GraphRule {
  readonly id = 'UI-39';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const external = new Set(graph.externals());
    const found: string[] = [];
    for (const { node } of reader.screens()) {
      const actions = reader.actionsOf(node.id);
      for (const error of reader.targets(node.id, UI_EDGE_KINDS.catches)) {
        const field = reader.catchField(node.id, error);
        const onForm = reader.catchForm(node.id, error);
        if (field === undefined && !onForm) continue;
        const names = CatchFieldRule.inputFields(
          reader,
          onForm
            ? actions.filter(({ props }) => props.row === undefined)
            : actions,
          error,
          external.has(error),
        );
        if (field === undefined) {
          if (names.size > 0) continue;
          found.push(
            `экран ${node.id} оставляет ошибку ${error} на форме, а действия с формой и этой ошибкой нет`,
          );
        } else if (!names.has(field)) {
          found.push(
            `экран ${node.id} привязывает ошибку ${error} к полю ${field}, которого нет во входе действий с этой ошибкой`,
          );
        }
      }
    }
    return found;
  }

  /**
   * Имена полей входа действий экрана, чей UC объявляет ошибку; у ошибки вне
   * домена — всех действий с UC. Действие без `input` полей не добавляет.
   */
  private static inputFields(
    reader: UiGraphReader,
    actions: readonly UiEntry<ActionView>[],
    error: string,
    external: boolean,
  ): ReadonlySet<string> {
    const names = new Set<string>();
    for (const { node, props } of actions) {
      const invoked = reader.targets(node.id, UI_EDGE_KINDS.invokes);
      if (invoked.length === 0) continue;
      const declares =
        external ||
        invoked.some((uc) =>
          reader.targets(uc, FAILS_WITH_KIND).includes(error),
        );
      if (!declares || props.input === undefined) continue;
      for (const name of new JsonSchemaView(props.input).fields()) {
        names.add(name);
      }
    }
    return names;
  }
}
