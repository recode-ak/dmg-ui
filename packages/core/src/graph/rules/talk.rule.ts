import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-53: экран-разговор (`talk`). Конец разговора — действие самого экрана,
 * его исполняет просьба прервать: без строки (`row`), ввода и ссылки. Вход
 * действий такого экрана не подтверждают (действие строки и вариант вклада —
 * тоже действия, строку это не касается): пока человек не ответил, вход
 * лежит в снимке. Коду `catches` с `form` (D-UI-235) здесь не место: отказ
 * на форме держит введённое. У действия строки нарушение о конце одно — о
 * строке.
 * @see ../../../../../docs/reference/rules.md
 */
export class TalkRule implements GraphRule {
  readonly id = 'UI-53';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node, props } of reader.screens()) {
      const { talk } = props;
      if (talk === undefined) continue;
      for (const error of reader.targets(node.id, UI_EDGE_KINDS.catches)) {
        if (!reader.catchForm(node.id, error)) continue;
        found.push(
          `экран ${node.id}: отказ ${error} на форме разговору не положен: введённое разговора канал не хранит`,
        );
      }
      const id = `${node.id}/${talk.end}`;
      const end = reader.actionsOf(node.id).find((item) => item.node.id === id);
      if (end === undefined) {
        found.push(
          `экран ${node.id}: talk.end называет ${talk.end}, такого действия нет`,
        );
      } else {
        const head = `действие ${id}: конец разговора`;
        if (end.props.row !== undefined) {
          found.push(`${head} не может быть действием строки`);
        } else {
          if (end.props.input !== undefined) {
            found.push(`${head} не может быть с вводом`);
          }
          if (end.props.link !== undefined) {
            found.push(`${head} не может быть ссылкой`);
          }
        }
      }
      for (const action of reader.movesOf(node.id)) {
        const { input, confirm } = action.props;
        const row = 'row' in action.props ? action.props.row : undefined;
        if (input === undefined || confirm === undefined || row !== undefined) {
          continue;
        }
        found.push(
          `действие ${action.node.id}: вход разговора не подтверждают: до ответа он лежит в снимке`,
        );
      }
    }
    return found;
  }
}
