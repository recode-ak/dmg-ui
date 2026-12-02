import type { Graph, GraphRule } from 'dmg-core/graph';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-18: получатели уведомления — непустой список полей. Из payload — поля
 * payload его события; из query UC — UC query с `system` в `callers`, а
 * значения входа UC — поля payload события; место (D-UI-143) — то же, только
 * списка полей нет: адресат задан именами полей выхода UC. Пустой список —
 * нарушение у payload и query: он не адресует уведомление никому.
 */
export class RecipientFieldsRule implements GraphRule {
  readonly id = 'UI-18';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node, props } of reader.notifications()) {
      const { recipients } = props;
      const head = `уведомление ${node.id}`;
      if (recipients.from === 'place') {
        found.push(
          ...this.fieldLines(
            reader,
            node.id,
            head,
            Object.values(recipients.input),
          ),
        );
        found.push(...this.queryLines(reader, node.id, head));
        continue;
      }
      if (recipients.fields.length === 0) {
        found.push(`${head}: список получателей пуст`);
      }
      found.push(
        ...this.fieldLines(
          reader,
          node.id,
          head,
          recipients.from === 'payload'
            ? recipients.fields
            : Object.values(recipients.input),
        ),
      );
      if (recipients.from === 'query') {
        found.push(...this.queryLines(reader, node.id, head));
      }
    }
    return found;
  }

  /** Поля получателей — поля payload события уведомления. */
  private fieldLines(
    reader: UiGraphReader,
    id: string,
    head: string,
    fields: readonly string[],
  ): string[] {
    const found: string[] = [];
    for (const event of reader.targets(id, UI_EDGE_KINDS.notifiedBy)) {
      const payload = reader.payloadFields(event);
      for (const field of fields) {
        if (payload && !payload.has(field)) {
          found.push(`${head}: поля ${field} нет в payload события ${event}`);
        }
      }
    }
    return found;
  }

  /** UC получателей: только query и с системным вызывающим. */
  private queryLines(
    reader: UiGraphReader,
    id: string,
    head: string,
  ): string[] {
    const found: string[] = [];
    for (const ucId of reader.targets(id, UI_EDGE_KINDS.recipients)) {
      const uc = reader.uc(ucId);
      if (!uc) continue;
      if (uc.type !== 'query') {
        found.push(`${head}: UC получателей ${ucId} — не query`);
      }
      if (!uc.callers.includes('system')) {
        found.push(`${head}: в callers UC получателей ${ucId} нет system`);
      }
    }
    return found;
  }
}
