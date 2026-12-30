import {
  type GraphDocsCode,
  type GraphDocsCodeQuery,
  GraphId,
  type GraphNode,
} from 'dmg-core/graph';
import type { UiCodeSlot, UiCodeTarget } from './ui-code.types';
import type { UiChannelSpec } from './ui-graph-provider.types';
import { UI_NODE_KINDS } from './ui-kinds';
import { UiLayers } from './ui-layers';

/**
 * Пути к коду узлов ядра UI по слоям фронта (`UiLayers`): описание — в слое
 * `ui` внутри папки модуля, код модуля — в `fe-logic`, представления — в слое
 * каждого канала проекта в порядке `channels`. Слоты выбираются словарём по
 * виду; вида нет в словаре — путей нет и поиска нет. Модуль — сегмент 1 `id`,
 * имя — последний сегмент. У модуля из пакета (`supplied`) и его узлов файлов
 * в проекте нет: путей не ищут.
 * @see ./ui-code.test.ts
 */
export class UiCode {
  private readonly slots: ReadonlyMap<string, readonly UiCodeSlot[]>;

  /** `supplied` — `id` модулей с отметкой `suppliedBy`. */
  constructor(
    channels: readonly UiChannelSpec[],
    private readonly supplied: ReadonlySet<string> = new Set(),
  ) {
    const views = channels.map(UiCode.view);
    this.slots = new Map([
      [UI_NODE_KINDS.module, [UiCode.ui('ui-module')]],
      [UI_NODE_KINDS.story, [UiCode.ui('story')]],
      [
        UI_NODE_KINDS.screen,
        [UiCode.ui('screen'), UiCode.logic('scode'), ...views],
      ],
      [
        UI_NODE_KINDS.notification,
        [UiCode.ui('notification'), UiCode.logic('ncode'), ...views],
      ],
    ]);
  }

  /**
   * Пути в порядке слотов: Def, код модуля, представления; промахи копит
   * `lookup`. Узел модуля из пакета — `undefined`: «не ищем», а не «не нашли».
   */
  of(node: GraphNode, lookup: GraphDocsCode): readonly string[] | undefined {
    const owner = GraphId.parse(node.id).segments.slice(0, 2).join('/');
    if (this.supplied.has(owner)) return undefined;
    const target = UiCode.targetOf(node);
    return (this.slots.get(node.kind) ?? []).flatMap((slot) =>
      lookup.find(UiCode.query(slot, target)),
    );
  }

  private static targetOf(node: GraphNode): UiCodeTarget {
    const { segments } = GraphId.parse(node.id);
    return { module: segments[1] ?? '', name: segments.at(-1) ?? '' };
  }

  private static query(
    slot: UiCodeSlot,
    { module, name }: UiCodeTarget,
  ): GraphDocsCodeQuery {
    return {
      place: { layer: slot.layer },
      module,
      name,
      suffix: slot.suffix,
      ...(slot.inModule === true ? { within: module } : {}),
      ...(slot.optional === true ? { optional: true } : {}),
    };
  }

  /** Описание UI: каталог слоя без `{m}`, поэтому поиск — внутри папки модуля. */
  private static ui(suffix: string): UiCodeSlot {
    return { layer: UiLayers.UI, suffix, inModule: true };
  }

  private static logic(suffix: string): UiCodeSlot {
    return { layer: UiLayers.LOGIC, suffix };
  }

  /**
   * Файл представления необязателен у канала на базе (перекрывает часть видов
   * базы) и у канала с общим набором (`views: 'optional'`).
   */
  private static view({ name, base, views }: UiChannelSpec): UiCodeSlot {
    const optional = base !== undefined || views === 'optional';
    return {
      layer: UiLayers.channelLayer(name),
      suffix: 'view',
      ...(optional ? { optional } : {}),
    };
  }
}
