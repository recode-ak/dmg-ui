import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from '../ui-kinds';

/**
 * UI-05: переход, вход приложения UI и цель-адрес исхода его сторис ведут на
 * экран из его сторис. Переход в отрезанную ветку — на старт сторис из связей
 * сторис приложения с экраном-источником, которой в приложении нет
 * (`omits`), — не нарушение; вход туда — нарушение. Пара (экран, цель)
 * называется один раз; цель входа — только если перехода на неё нет.
 * Переход экрана — его действие или вариант вклада его места; ветка
 * варианта отрезана, если цель — старт сторис модуля вклада, которой в
 * приложении нет (связь варианта, `AppReach`).
 */
export class TransitionOutsideAppRule implements GraphRule {
  readonly id = 'UI-05';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node: app } of reader.apps()) {
      const inside = reader.appScreens(app.id);
      const stories = new Set(reader.appStories(app.id));
      const omitted = new Set(reader.targets(app.id, UI_EDGE_KINDS.omits));
      const outside = (to: string) =>
        reader.kindOf(to) === UI_NODE_KINDS.screen && !inside.has(to);
      const cut = (screen: string, move: string, to: string) =>
        (reader.kindOf(move) === UI_NODE_KINDS.variant
          ? reader.variantLeads(move, to)
          : reader.ledTo(
              reader.storiesOf(screen).filter((story) => stories.has(story)),
              to,
            )
        ).some((lead) => omitted.has(lead));
      const reported = new Set<string>();
      const named = new Set<string>();
      for (const screen of reader.inGraphOrder(inside)) {
        for (const action of reader.movesOf(screen.id)) {
          for (const to of reader.targets(
            action.node.id,
            UI_EDGE_KINDS.leadsTo,
          )) {
            if (!outside(to) || cut(screen.id, action.node.id, to)) continue;
            reported.add(to);
            if (named.has(`${screen.id} ${to}`)) continue;
            named.add(`${screen.id} ${to}`);
            found.push(
              `приложение ${app.id}: экран ${screen.id} ведёт на ${to}, которого нет в его сторис и не заявлен в связях сторис`,
            );
          }
        }
      }
      for (const to of reader.targets(app.id, UI_EDGE_KINDS.entry)) {
        if (!outside(to) || reported.has(to)) continue;
        found.push(
          `приложение ${app.id}: вход ведёт на ${to}, которого нет в его сторис`,
        );
      }
      for (const story of reader.inGraphOrder(stories)) {
        for (const outcome of reader.outcomesOf(story.id)) {
          const after = outcome.after;
          if (typeof after !== 'object' || !outside(after.screen)) continue;
          found.push(
            `приложение ${app.id}: сторис ${story.id} направляет исход ${outcome.name} на ${after.screen}, которого нет в его сторис`,
          );
        }
      }
    }
    return found;
  }
}
