import {
  type GraphContribution,
  type GraphDocsKind,
  GraphError,
  type GraphKinds,
  type GraphProvider,
  type GraphRule,
  type SourceLayer,
} from 'dmg-core/graph';
import { UiIds } from '../address/ui-ids';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import { UiDocs } from './ui-docs';
import { UiEdges } from './ui-edges';
import { SHARED_FOLDER } from './ui-graph-provider.const';
import type { UiGraphSpec } from './ui-graph-provider.types';
import { UI_KINDS, UI_PROVIDER, UI_VERSION } from './ui-kinds';
import { UiLayers } from './ui-layers';
import { UiNodes } from './ui-nodes';
import { UiRules } from './ui-rules';

/**
 * Поставщик графа ядра UI: узлы и рёбра набора UI и его приложений UI, слои
 * фронта для `arch:check`. Один поставщик на набор: имя `dmg-ui` уникально в
 * графе.
 */
export class UiGraphProvider implements GraphProvider {
  readonly name = UI_PROVIDER;
  readonly version = UI_VERSION;

  // Слои и имена сторис — в конструкторе: имя модуля или канала, занятое
  // слоем, и сторис `shared` — отказ сборки поставщика, до проверки
  // архитектуры.
  private readonly frontLayers: UiLayers;
  private docsKinds: readonly GraphDocsKind[] | undefined;

  constructor(private readonly spec: UiGraphSpec) {
    UiGraphProvider.verifyStoryNames(spec.set);
    this.frontLayers = new UiLayers(spec.set, spec.channels);
  }

  kinds(): GraphKinds {
    return UI_KINDS;
  }

  /**
   * Повтор `id` в наборе поднимается как `GraphError`: проверка архитектуры
   * показывает «граф не собран», а не падает исключением.
   */
  contribute(): GraphContribution {
    const { set, apps } = this.spec;
    const ids = UiGraphProvider.idsOf(this.spec);
    return {
      nodes: new UiNodes(set, apps, ids).list(),
      edges: new UiEdges(set, apps, ids).list(),
    };
  }

  rules(): readonly GraphRule[] {
    return UiRules.of(this.spec.set);
  }

  layers(): readonly SourceLayer[] {
    return this.frontLayers.list();
  }

  /** Раскладка видов ядра UI для `docs gen` (D-UI-155, D-UI-156); раскладка — в `UiDocs`. */
  docs(): readonly GraphDocsKind[] {
    this.docsKinds ??= new UiDocs(
      this.spec.channels,
      UiGraphProvider.suppliedOf(this.spec.set),
    ).kinds();
    return this.docsKinds;
  }

  // Не в конструкторе: повтор `id` обязан стать отказом `contribute`, а `UiIds`
  // бросил бы раньше.
  private static suppliedOf(set: AnyUiSetDef): ReadonlySet<string> {
    const ids = new UiIds(set);
    return new Set(
      set.modules
        .filter((module) => module.suppliedBy !== undefined)
        .map((module) => ids.module(module)),
    );
  }

  // Папка сторис — `<модуль>/<сторис>/`, рядом с `<модуль>/shared/` общих
  // экранов модуля: сторис `shared` заняла бы её.
  private static verifyStoryNames(set: AnyUiSetDef): void {
    for (const module of set.modules) {
      if (module.stories.some((story) => story.name === SHARED_FOLDER)) {
        throw new Error(
          `набор UI: сторис ${SHARED_FOLDER} модуля ${module.name} — имя занято папкой общих экранов модуля`,
        );
      }
    }
  }

  private static idsOf(spec: UiGraphSpec): UiIds {
    try {
      return new UiIds(spec.set);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new GraphError('duplicate-node', message, { cause: error });
    }
  }
}
