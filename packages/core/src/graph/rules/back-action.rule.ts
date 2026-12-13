import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';

/**
 * UI-48: действие вместо возврата по пути (`back: true`) — не больше
 * одного на экран; одно нажатие без ввода — просьба вернуться не выбирает
 * строку и не начинает ввод: без строки (`row`), без входа (`input` или
 * `fields`) и не основное (основное принимает набранный текст). У действия
 * строки нарушение одно — о строке: вход у него есть всегда, а основное
 * называет UI-38. Тексты нарушений — словами каналов из rules.md. Действие строки несёт и
 * вход — нарушение одно, о строке. Сочетание со ссылкой бросает конструктор
 * Def.
 * @see ../../../../../docs/reference/rules.md
 */
export class BackActionRule implements GraphRule {
  readonly id = 'UI-48';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node, props } of reader.screens()) {
      const backs = reader
        .actionsOf(node.id)
        .filter((action) => action.props.back === true);
      if (backs.length > 1) {
        const names = backs.map((action) =>
          action.node.id.slice(node.id.length + 1),
        );
        found.push(
          `экран ${node.id}: действий вместо «Назад» больше одного: ${names.join(', ')}`,
        );
      }
      for (const action of backs) {
        const head = `действие ${action.node.id}: действие вместо «Назад»`;
        if (action.props.row !== undefined) {
          found.push(`${head} не может быть действием строки`);
          continue;
        }
        if (action.props.input !== undefined) {
          found.push(`${head} не может быть с вводом`);
        }
        if (props.primary === action.node.id.slice(node.id.length + 1)) {
          found.push(`${head} не может быть основным`);
        }
      }
    }
    return found;
  }
}
