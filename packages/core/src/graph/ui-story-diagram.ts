import { type Graph, GraphId } from 'dmg-core/graph';
import { mermaidId, mermaidLabel } from './mermaid-text';
import { UiGraphReader } from './ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from './ui-kinds';

/** Переход сторис: экран-начало, экран-цель и подписи действий по `id`. */
type StoryMove = {
  readonly from: string;
  readonly to: string;
  readonly labels: string[];
};

/**
 * Диаграмма Mermaid переходов сторис (D-UI-155): узлы — её экраны и цели
 * переходов, рёбра — переходы действий её экранов. Порядок узлов и рёбер — по
 * `id`, поэтому текст не зависит от порядка вклада поставщиков и графа.
 */
export class UiStoryDiagram {
  private static readonly HEADER = 'flowchart LR';
  private static readonly ENTRY = 'start(("Старт"))';
  private static readonly INDENT = '  ';

  constructor(private readonly graph: Graph) {}

  /** Строки диаграммы без ограды блока: `flowchart LR`, вход, узлы, рёбра. */
  lines(storyId: string): readonly string[] {
    const reader = new UiGraphReader(this.graph);
    const screens = reader.storyScreens(storyId).sort(GraphId.compare);
    const moves = this.moves(screens);
    const start = reader.startOf(storyId);
    const inside = new Set(screens);
    const outside = new Set<string>();
    for (const move of moves) {
      if (!inside.has(move.to)) outside.add(move.to);
    }
    if (start !== undefined && !inside.has(start)) outside.add(start);
    return [
      UiStoryDiagram.HEADER,
      ...(start === undefined
        ? []
        : [
            `${UiStoryDiagram.INDENT}${UiStoryDiagram.ENTRY} --> ${mermaidId(start)}`,
          ]),
      ...screens.map((id) => this.screenLine(id)),
      ...[...outside].sort(GraphId.compare).map((id) => this.outsideLine(id)),
      ...moves.map((move) => this.edgeLine(move)),
    ];
  }

  /** Узел экрана сторис: прямоугольник, отличим от внешнего по форме. */
  private screenLine(id: string): string {
    return `${UiStoryDiagram.INDENT}${mermaidId(id)}["${this.labelOf(id)}"]`;
  }

  /** Узел цели переходов вне сторис: стадион, подпись — `label` узла или `id`. */
  private outsideLine(id: string): string {
    return `${UiStoryDiagram.INDENT}${mermaidId(id)}(["${this.labelOf(id)}"])`;
  }

  private edgeLine(move: StoryMove): string {
    const labels = move.labels.map((label) => mermaidLabel(label));
    return [
      UiStoryDiagram.INDENT,
      mermaidId(move.from),
      ` -->|"${labels.join(', ')}"| `,
      mermaidId(move.to),
    ].join('');
  }

  private labelOf(id: string): string {
    return mermaidLabel(this.graph.node(id)?.label ?? id);
  }

  /**
   * Переходы экранов сторис по рёбрам `leadsTo` их действий; пара «экран →
   * экран» — один переход с подписями по `id` действия, без повторов.
   */
  private moves(screens: readonly string[]): StoryMove[] {
    const found = new Map<string, StoryMove>();
    for (const screen of screens) {
      for (const action of this.actionsOf(screen)) {
        const label = this.graph.node(action)?.label ?? action;
        for (const edge of this.graph.outgoing(action, UI_EDGE_KINDS.leadsTo)) {
          // Ключ — пара `id` в записи, а не склейка: `id` содержит `/`.
          const key = JSON.stringify([screen, edge.to]);
          const move = found.get(key) ?? {
            from: screen,
            to: edge.to,
            labels: [],
          };
          if (!move.labels.includes(label)) move.labels.push(label);
          found.set(key, move);
        }
      }
    }
    return [...found.values()].sort(
      (a, b) => GraphId.compare(a.from, b.from) || GraphId.compare(a.to, b.to),
    );
  }

  private actionsOf(screen: string): readonly string[] {
    return this.graph
      .children(screen)
      .filter((node) => node.kind === UI_NODE_KINDS.action)
      .map((node) => node.id)
      .sort(GraphId.compare);
  }
}
