import type { Graph, GraphRule } from 'dmg-core/graph';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-41 (D-UI-143): у уведомления в место (`recipients.from: 'place'`) нет
 * ссылок — ссылки-варианты ведут в личный диалог, которого у места нет, — а
 * каждый UC чтения вызывается системой: своего вызывающего у человека-места
 * нет. В `data` нет полей с `F.sensitive` и `F.secret`: данные места видит
 * вся группа, включая вступивших позже. Мест вкладов (`sockets`) нет: вклад
 * читает от имени получателя по своим `reads`, системное чтение и запрет
 * помеченных данных на него не распространяются. Уведомлений людей правило
 * не касается. Не бросает: свойства не по схеме — пропуск.
 */
export class PlaceNotificationRule implements GraphRule {
  readonly id = 'UI-41';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    return reader
      .notifications()
      .filter(({ props }) => props.recipients.from === 'place')
      .flatMap(({ node, props }) =>
        PlaceNotificationRule.node(reader, node.id, props.data),
      );
  }

  /**
   * Строки одного уведомления: ссылки, места вкладов, помеченные поля
   * `data`, затем UC чтения без `system`.
   */
  private static node(
    reader: UiGraphReader,
    id: string,
    data: Readonly<Record<string, unknown>>,
  ): string[] {
    const head = `уведомление ${id}`;
    return [
      ...reader
        .targets(id, UI_EDGE_KINDS.links)
        .map((screen) => `${head}: ссылка ${screen} у уведомления в место`),
      ...reader
        .targets(id, UI_EDGE_KINDS.hosts)
        .map((socket) => `${head}: место ${socket} у уведомления в место`),
      ...PlaceNotificationRule.data(head, data),
      ...reader
        .targets(id, UI_EDGE_KINDS.reads)
        .flatMap((ucId) => PlaceNotificationRule.read(reader, head, ucId)),
    ];
  }

  /**
   * Поля `data` с `F.sensitive` и `F.secret`: группе их видеть нельзя. Путь —
   * одна строка: `F.secret` ставит обе метки, и две строки об одном поле
   * читались бы как две находки.
   */
  private static data(
    head: string,
    data: Readonly<Record<string, unknown>>,
  ): string[] {
    return new JsonSchemaView(data)
      .markedPaths()
      .map(({ path, mark }) => `${head}: поле ${path} схемы data с F.${mark}`);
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
