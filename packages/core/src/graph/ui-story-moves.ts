import { type GraphDocsContext, GraphId, type GraphNode } from 'dmg-core/graph';
import { UiGraphReader } from './ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from './ui-kinds';
import type { StoryMove } from './ui-story-moves.types';

/**
 * Переходы сторис списком: строка на экран-источник сторис, в ней
 * цели по `id` с подписями действий, которые к цели ведут. Переход — ребро
 * `leadsTo` действия экрана сторис; исходы и связи сторис не входят. Порядок
 * источников, целей и действий — по `id`, поэтому текст не зависит от порядка
 * вклада поставщиков.
 * @see ./ui-story-moves.test.ts
 */
export class UiStoryMoves {
  private readonly reader: UiGraphReader;

  constructor(private readonly context: GraphDocsContext) {
    this.reader = new UiGraphReader(context.graph);
  }

  /** Строка на экран-источник сторис; нет переходов — пусто. */
  lines(storyId: string): readonly string[] {
    const bySource = new Map<string, StoryMove[]>();
    for (const move of this.moves(storyId)) {
      bySource.set(move.from, [...(bySource.get(move.from) ?? []), move]);
    }
    return [...bySource].map(
      ([from, moves]) =>
        `- ${this.context.link(from)} → ${moves.map((move) => this.target(move)).join(', ')}`,
    );
  }

  /** Цель ссылкой и подписи действий без повторов, в порядке `id` действия. */
  private target(move: StoryMove): string {
    const labels = new Set(
      move.actions.map((id) => this.context.graph.node(id)?.label ?? id),
    );
    return `${this.context.link(move.to)} (${[...labels].join(', ')})`;
  }

  /** Переходы по паре «источник → цель», отсортированные по `id` пары. */
  private moves(storyId: string): readonly StoryMove[] {
    const screens = new Set(this.reader.storyScreens(storyId));
    const actions = this.reader
      .nodes(UI_NODE_KINDS.action)
      .filter(
        (node): node is GraphNode & { readonly parent: string } =>
          node.parent !== undefined && screens.has(node.parent),
      )
      .sort((a, b) => GraphId.compare(a.id, b.id));
    const found = new Map<string, StoryMove>();
    for (const action of actions) {
      const from = action.parent;
      for (const edge of this.context.graph.outgoing(
        action.id,
        UI_EDGE_KINDS.leadsTo,
      )) {
        // Ключ — пара `id` в записи, а не склейка: `id` содержит `/`.
        const key = JSON.stringify([from, edge.to]);
        const before = found.get(key)?.actions ?? [];
        found.set(key, { from, to: edge.to, actions: [...before, action.id] });
      }
    }
    return [...found.values()].sort(
      (a, b) => GraphId.compare(a.from, b.from) || GraphId.compare(a.to, b.to),
    );
  }
}
