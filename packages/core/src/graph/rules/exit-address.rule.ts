import type { Graph, GraphRule } from 'dmg-core/graph';
import { DataPath } from '../../manifest/data-path';
import { UiGraphReader } from '../ui-graph-reader';
import type { ScreenView } from '../ui-graph-reader.types';

/**
 * UI-49: цель исхода по данным выхода (`ScreenDef.atExit`) собирается: у
 * каждого выхода исхода есть `data`, путь каждого параметра ведёт к полю
 * данных выхода (`DataPath.branches`: ветви `anyOf`/`oneOf` обходятся, поле
 * есть хоть в одной), ключи — поля `params` экрана цели. Тип поля с
 * параметром не сверяется: адрес не по схеме канал не открывает и уходит
 * назад. Экран цели или выхода вне набора — не здесь (UI-22, UI-23).
 * @see ../../../../../docs/reference/rules.md
 */
export class ExitAddressRule implements GraphRule {
  readonly id = 'UI-49';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const screens = new Map(
      reader.screens().map(({ node, props }) => [node.id, props]),
    );
    const found: string[] = [];
    for (const { node, props } of reader.stories()) {
      for (const outcome of props.outcomes) {
        const after = outcome.after;
        if (typeof after !== 'object' || !('from' in after)) continue;
        const head = `сторис ${node.id}: исход ${outcome.name}`;
        const target = screens.get(after.screen);
        if (target !== undefined) {
          found.push(
            ...ExitAddressRule.foreignKeys(after.from, target).map(
              (key) => `${head}: ${key} — не параметр экрана ${after.screen}`,
            ),
          );
        }
        for (const { screen, exit } of outcome.exits) {
          const exits = screens.get(screen)?.exits;
          if (exits === undefined) continue;
          const data = exits.find((e) => e.name === exit)?.data;
          if (data === undefined) {
            found.push(
              `${head}: у выхода ${screen}.${exit} нет data — параметры ${after.screen} не из чего собрать`,
            );
            continue;
          }
          for (const [param, path] of Object.entries(after.from)) {
            if (DataPath.branches(data, path).length > 0) continue;
            found.push(
              `${head}: пути ${path} параметра ${param} нет в data выхода ${screen}.${exit}`,
            );
          }
        }
      }
    }
    return found;
  }

  /** Ключи путей, которых нет среди полей `params` экрана цели. */
  private static foreignKeys(
    from: Readonly<Record<string, string>>,
    target: ScreenView,
  ): string[] {
    const properties = target.params.properties;
    const fields =
      typeof properties === 'object' && properties !== null ? properties : {};
    return Object.keys(from).filter((key) => !Object.hasOwn(fields, key));
  }
}
