import {
  type GraphDocsContext,
  type GraphDocsKind,
  GraphId,
  type GraphNode,
} from 'dmg-core/graph';
import { UiGraphReader } from './ui-graph-reader';
import { UI_EDGE_KINDS, UI_NODE_KINDS } from './ui-kinds';
import type { UiRecipientsProps } from './ui-props.types';
import { SECTION_NOT_BY_SCHEMA } from './ui-story-docs.const';

/**
 * Раздел уведомления (D-UI-155) — «Кому и когда»: событие, получатели по виду
 * (`payload`, `query`, `place`) и экран. Свойства не по схеме — одна пометка
 * вместо раздела; остальное выводит общий рендер.
 */
export class UiNotificationDocs implements GraphDocsKind {
  /** Нет ребра `recipients`: откуда брать получателей, граф не говорит. */
  private static readonly NO_UC = 'UC не указан — нет ребра `recipients`';

  readonly kind = UI_NODE_KINDS.notification;

  section(node: GraphNode, context: GraphDocsContext): readonly string[] {
    const reader = new UiGraphReader(context.graph);
    const notification = reader.notification(node.id);
    if (notification === undefined) return [SECTION_NOT_BY_SCHEMA];
    const uc = reader.targets(node.id, UI_EDGE_KINDS.recipients)[0];
    return [
      '## Кому и когда',
      `- Событие: ${UiNotificationDocs.linkOf(reader.targets(node.id, UI_EDGE_KINDS.notifiedBy)[0], context)}`,
      `- Получатели: ${UiNotificationDocs.recipientsLine(notification.recipients, uc, context)}`,
      `- Экран: ${UiNotificationDocs.linkOf(reader.targets(node.id, UI_EDGE_KINDS.links)[0], context)}`,
    ];
  }

  /** Получатели по виду: `payload` — поля события, `query` и `place` — выход UC. */
  private static recipientsLine(
    recipients: UiRecipientsProps,
    uc: string | undefined,
    context: GraphDocsContext,
  ): string {
    switch (recipients.from) {
      case 'payload':
        return `из payload события, поля ${UiNotificationDocs.fieldNames(recipients.fields)}`;
      case 'query':
        return uc === undefined
          ? UiNotificationDocs.NO_UC
          : [
              `выход UC ${UiNotificationDocs.linkOf(uc, context)} (ребро \`${UI_EDGE_KINDS.recipients}\`), вход: ${UiNotificationDocs.pairs(recipients.input)}`,
              `поля выхода ${UiNotificationDocs.fieldNames(recipients.fields)}`,
            ].join('; ');
      case 'place':
        return uc === undefined
          ? UiNotificationDocs.NO_UC
          : [
              `место по выходу UC ${UiNotificationDocs.linkOf(uc, context)}: сообщество — поле \`${recipients.place.community}\`, тема — поле \`${recipients.place.topic}\``,
              `вход: ${UiNotificationDocs.pairs(recipients.input)}`,
            ].join('; ');
      default:
        return UiNotificationDocs.unknownRecipients(recipients);
    }
  }

  /** Имена полей в обратных кавычках, в порядке свойства; пустой список — прочерк. */
  private static fieldNames(fields: readonly string[]): string {
    return fields.length === 0
      ? '—'
      : fields.map((field) => `\`${field}\``).join(', ');
  }

  /** Вход UC: `поле UC` ← payload `поле события`, ключи — по кодовым единицам. */
  private static pairs(input: Readonly<Record<string, string>>): string {
    return Object.keys(input)
      .sort(GraphId.compare)
      .map((field) => `\`${field}\` ← payload \`${input[field]}\``)
      .join(', ');
  }

  private static linkOf(
    id: string | undefined,
    context: GraphDocsContext,
  ): string {
    return id === undefined ? 'нет' : context.link(id);
  }

  /** Вид получателей, которого раздел не знает (ERR-06). */
  private static unknownRecipients(recipients: never): never {
    throw new Error(
      `UiNotificationDocs: неизвестный вид получателей ${String((recipients as { from?: unknown }).from)}`,
    );
  }
}
