import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';

/**
 * UI-46: у варианта вклада «что будет» (`effect`) не пусто — пустая строка
 * или одни пробелы без подстановок нарушают правило: человек выбирает, не
 * зная последствий. Подстановка `{путь}` — текст есть; что в ней окажется
 * на показе, правило не видит.
 * @see ../../../../../docs/reference/rules.md
 */
export class VariantEffectRule implements GraphRule {
  readonly id = 'UI-46';

  check(graph: Graph): readonly string[] {
    return new UiGraphReader(graph)
      .variants()
      .filter(({ props }) => props.effect.trim() === '')
      .map(({ node }) => `вариант ${node.id}: «что будет» пусто`);
  }
}
