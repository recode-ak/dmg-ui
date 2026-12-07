// Помощники тестов состояния из графа: учебное приложение через `StateDocs`
// и вручную собранный граф для случаев, которых в учебном наборе нет.
import {
  AppGraph,
  Graph,
  type GraphApp,
  type GraphContribution,
  type GraphDocsContext,
  type GraphEdge,
  type GraphNode,
  StateDocs,
} from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import { ExampleUiSetDef } from 'dmg-ui/example';
import { UiGraphProvider } from '../src/graph/ui-graph-provider';
import { UI_KINDS, UI_PROVIDER, UI_VERSION } from '../src/graph/ui-kinds';
import { ExampleStubUiAppDef } from './ui-app.fixture';

/** Поставщик с обратным порядком вклада: вывод от порядка вклада не зависит. */
class ReversedUiGraphProvider extends UiGraphProvider {
  override contribute(): GraphContribution {
    const { nodes, edges } = super.contribute();
    return { nodes: nodes.toReversed(), edges: edges.toReversed() };
  }
}

/** Учебное приложение с набором UI: вход `StateDocs`, граф и файлы дерева. */
export class ExampleUiState {
  /** `reversed` — вклад узлов и рёбер поставщика идёт в обратном порядке. */
  constructor(private readonly reversed = false) {}

  app(): GraphApp {
    const options = {
      set: ExampleUiSetDef,
      apps: [ExampleStubUiAppDef],
      channels: [],
    };
    return {
      def: ExampleAppDef,
      providers: [
        this.reversed
          ? new ReversedUiGraphProvider(options)
          : new UiGraphProvider(options),
      ],
    };
  }

  graph(): Graph {
    return new AppGraph(this.app()).build();
  }

  /** Файлы дерева состояния: путь → текст. */
  files(): Map<string, string> {
    return new Map(
      new StateDocs(this.app()).files().map((f) => [f.path, f.text]),
    );
  }
}

type SketchNode = Omit<GraphNode, 'parent'>;

/** Вход сторис в наброске: свойства `startsFrom` как в графе. */
export type SketchEntry = {
  readonly via: string;
  readonly from: string;
  readonly screen: string;
  readonly name?: string;
  readonly event?: string;
};

/**
 * Набросок графа `dmg-ui` вручную, мимо схем свойств: набор `ui`, модуль
 * `ui/m`, дальше экраны `ui/m/<имя>`, действия `ui/m/<экран>/<имя>`,
 * сторис и уведомления `ui/m/<имя>`. Нужен там, где учебный набор не даёт
 * случая (петля, `place`, свойства не по схеме).
 */
export class UiGraphSketch {
  static readonly MODULE = 'ui/m';

  private readonly nodes: SketchNode[] = [];
  private readonly edges: GraphEdge[] = [];

  constructor() {
    this.node('uiSet', 'ui', { app: 'app' });
    this.node('uiModule', UiGraphSketch.MODULE, { section: false });
  }

  static id(name: string): string {
    return `${UiGraphSketch.MODULE}/${name}`;
  }

  /** Ссылка-заглушка: любой `id` — `«id»`, чтобы тест видел, куда ведёт раздел. */
  static context(graph: Graph): GraphDocsContext {
    return { graph, link: (id) => `«${id}»` };
  }

  node(
    kind: string,
    id: string,
    props: Record<string, unknown> = {},
    label: string = id.split('/').at(-1) ?? id,
  ): this {
    this.nodes.push({
      kind,
      id,
      label,
      description: `Описание ${label}.`,
      visible: false,
      provider: UI_PROVIDER,
      props,
    });
    return this;
  }

  edge(kind: string, from: string, to: string): this {
    this.edges.push({ kind, from, to, provider: UI_PROVIDER, props: {} });
    return this;
  }

  screen(name: string, label = name): this {
    return this.node('screen', UiGraphSketch.id(name), {}, label);
  }

  /** Действие экрана; `to` — `id` цели ребра `leadsTo`, если переход есть. */
  action(screen: string, name: string, label: string, to?: string): this {
    const id = `${UiGraphSketch.id(screen)}/${name}`;
    this.node('action', id, {}, label);
    return to === undefined ? this : this.edge('leadsTo', id, to);
  }

  story(
    name: string,
    start: string,
    screens: readonly string[],
    startsFrom: readonly SketchEntry[] = [],
  ): this {
    const id = UiGraphSketch.id(name);
    this.node('story', id, {
      callers: [],
      goal: 'цель',
      start,
      outcomes: [],
      startsFrom,
    });
    for (const screen of screens) {
      this.edge('includes', id, UiGraphSketch.id(screen));
    }
    return this;
  }

  notification(
    name: string,
    recipients: Record<string, unknown>,
    links: {
      readonly event?: string;
      readonly screen?: string;
      readonly uc?: string;
    } = {},
  ): this {
    const id = UiGraphSketch.id(name);
    this.node('notification', id, { recipients, data: {}, examples: [] });
    if (links.event) this.edge('notifiedBy', id, links.event);
    if (links.screen) this.edge('links', id, links.screen);
    if (links.uc) this.edge('recipients', id, links.uc);
    return this;
  }

  /** Граф; `reversed` подаёт узлы и рёбра в обратном порядке. */
  build(reversed = false): Graph {
    return new Graph({
      providers: [
        {
          name: UI_PROVIDER,
          version: UI_VERSION,
          nodeKinds: UI_KINDS.nodes.map(({ kind, label, description }) => ({
            kind,
            label,
            description,
          })),
          edgeKinds: UI_KINDS.edges.map(({ kind, label, description }) => ({
            kind,
            label,
            description,
          })),
        },
      ],
      nodes: reversed ? this.nodes.toReversed() : this.nodes,
      edges: reversed ? this.edges.toReversed() : this.edges,
    });
  }

  /** Узел графа; нет узла — ошибка теста. */
  static nodeOf(graph: Graph, id: string): GraphNode {
    const node = graph.node(id);
    if (node === undefined) throw new Error(`Нет узла ${id}`);
    return node;
  }
}
