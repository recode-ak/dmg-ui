// Помощники тестов путей к коду UI: раскладка проекта без диска и заглушка
// поиска, записывающая запросы слотов. Файлы `packages/example` читает тест.
import {
  type CodeLayout,
  CodePaths,
  type GraphDocsCode,
  type GraphDocsCodeQuery,
} from 'dmg-core/graph';
import type { UiChannelSpec } from '../src/graph/ui-graph-provider.types';

/** Каналы учебного набора: `telegram` — на базе `chat`, перекрывает часть видов. */
export const CHANNEL = { base: 'chat', over: 'telegram', site: 'web' } as const;

export const EXAMPLE_CHANNELS: readonly UiChannelSpec[] = [
  { name: CHANNEL.base },
  { name: CHANNEL.over, base: CHANNEL.base },
  { name: CHANNEL.site },
];

/**
 * Раскладка `layers` проекта: `ui` — корень описания без `{m}`, остальное —
 * `src/frontend/{m}/<слой>`. Слои из `omit` в раскладке не заданы.
 */
export class UiCodeLayout implements CodeLayout {
  private static readonly DIRS: Readonly<Record<string, string>> = {
    ui: 'src/platform/ui',
    'fe-app': 'src/frontend/app',
    'fe-logic': 'src/frontend/{m}/logic',
    'fe-chat': 'src/frontend/{m}/chat',
    'fe-telegram': 'src/frontend/{m}/telegram',
    'fe-web': 'src/frontend/{m}/web',
  };

  constructor(private readonly omit: readonly string[] = []) {}

  domainDir(module: string): string {
    return `src/platform/domain/${module}`;
  }

  backendDir(module: string): string {
    return `src/backend/${module}`;
  }

  layerDir(layer: string, module: string): string {
    return (UiCodeLayout.DIRS[layer] ?? layer).replace('{m}', module);
  }

  layerNames(): string[] {
    return Object.keys(UiCodeLayout.DIRS).filter((n) => !this.omit.includes(n));
  }
}

/** Индекс кода по списку файлов `packages/example` (пути от его корня). */
export class UiCodeFixture {
  /** `omitLayers` — слои, которых в раскладке проекта нет. */
  constructor(private readonly omitLayers: readonly string[] = []) {}

  paths(files: readonly string[]): CodePaths {
    return CodePaths.of(new UiCodeLayout(this.omitLayers), files);
  }
}

/** Заглушка поиска кода: записывает запросы, ответ — путь из слота. */
export class RecordingCode implements GraphDocsCode {
  readonly queries: GraphDocsCodeQuery[] = [];

  find(query: GraphDocsCodeQuery): readonly string[] {
    this.queries.push(query);
    return [
      `${query.place === 'domain' || query.place === 'backend' ? query.place : query.place.layer}:${query.name}.${query.suffix}`,
    ];
  }
}
