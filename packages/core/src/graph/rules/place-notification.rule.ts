import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-41 (D-UI-143): у уведомления в место (`recipients.from: 'place'`) нет
 * ссылок — ссылки-варианты ведут в личный диалог, которого у места нет, — а
 * каждый UC чтения вызывается системой: своего вызывающего у человека-места
 * нет. Уведомлений людей правило не касается. Не бросает: свойства не по
 * схеме — пропуск.
 */
export class PlaceNotificationRule implements GraphRule {
  readonly id = 'UI-41';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    return reader
      .notifications()
      .filter(({ props }) => props.recipients.from === 'place')
      .flatMap(({ node }) => PlaceNotificationRule.node(reader, node.id));
  }

  /** Строки одного уведомления: ссылки, затем UC чтения без `system`. */
  private static node(reader: UiGraphReader, id: string): string[] {
    const head = `уведомление ${id}`;
    return [
      ...reader
        .targets(id, UI_EDGE_KINDS.links)
        .map((screen) => `${head}: ссылка ${screen} у уведомления в место`),
      ...reader
        .targets(id, UI_EDGE_KINDS.reads)
        .flatMap((ucId) => PlaceNotificationRule.read(reader, head, ucId)),
    ];
  }

  /** UC чтения места — только с системным вызывающим. */
  private static read(
    reader: UiGraphReader,
    head: string,
    ucId: string,
  ): string[] {
    const uc = reader.uc(ucId);
    if (!uc || uc.callers.includes('system')) return [];
    return [`${head}: в callers UC чтения ${ucId} нет system`];
  }
}
