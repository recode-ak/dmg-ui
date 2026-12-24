import type { Graph, GraphNode, GraphRule } from 'dmg-core/graph';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';
import type { ScreenView, UiEntry } from '../ui-graph-reader.types';

/**
 * UI-52: вход с текстом (`text: true`) отдаёт остаток команды основному
 * действию экрана: у экрана есть основное действие, у того одно поле, и оно
 * не секрет — команда остаётся в переписке. Основное с несуществующим именем
 * называет UI-16.
 * @see ../../../../../docs/reference/rules.md
 */
export class EntryTextRule implements GraphRule {
  readonly id = 'UI-52';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const screens = new Map(
      reader.screens().map((screen) => [screen.node.id, screen]),
    );
    const found: string[] = [];
    for (const { node, props } of reader.apps()) {
      for (const entry of props.entries) {
        const screen = screens.get(entry.screen);
        if (entry.text !== true || screen === undefined) continue;
        const head = EntryTextRule.head(node, entry.name);
        const line = EntryTextRule.issue(reader, screen);
        if (line !== undefined) found.push(`${head}: ${line}`);
      }
    }
    return found;
  }

  private static head(app: GraphNode, entry: string): string {
    return `приложение ${app.id}: вход ${entry} с текстом`;
  }

  /** Что не так с основным действием экрана входа; всё по форме — `undefined`. */
  private static issue(
    reader: UiGraphReader,
    { node, props }: UiEntry<ScreenView>,
  ): string | undefined {
    if (props.primary === undefined) {
      return `у экрана ${node.id} нет основного действия`;
    }
    const id = `${node.id}/${props.primary}`;
    const action = reader
      .actionsOf(node.id)
      .find((item) => item.node.id === id);
    if (action === undefined) return undefined;
    const input = new JsonSchemaView(action.props.input ?? {});
    const fields = input.fields();
    if (fields.length !== 1) {
      return `у действия ${id} полей ${fields.length}, нужно одно`;
    }
    const [secret] = input.secretFields();
    return secret === undefined
      ? undefined
      : `поле ${secret} действия ${id} — секрет, а команда остаётся в переписке`;
  }
}
