import type { Graph, GraphRule } from 'dmg-core/graph';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/**
 * UI-42: форма действия уведомления (D-UI-147) — поля `input` есть в payload
 * события уведомления, ключи `input` — поля входа UC, обязательное поле
 * входа получает значение; у уведомления в место действий нет. Типы полей
 * правило не сверяет: это проверка входа при доставке. Вход UC не объект
 * (`anyOf`, вариант) — ключи и обязательные поля не сверяются. Действие-ссылка
 * (D-UI-168) входа не имеет — сверки нет; у места и она — нарушение.
 * @see D-UI-168
 */
export class NotificationActionRule implements GraphRule {
  readonly id = 'UI-42';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node, props } of reader.notificationActions()) {
      const head = `действие уведомления ${node.id}`;
      // Родитель действия — уведомление: `id` действия под его `id`.
      const notification = node.parent;
      if (notification === undefined) continue;
      if (reader.isPlaceNotification(notification)) {
        found.push(
          `${head}: у уведомления в место действий нет — адресата-человека и вызывающего нет`,
        );
        continue;
      }
      // У действия-ссылки входа нет — сверять нечего (D-UI-168).
      if ('link' in props) continue;
      found.push(
        ...NotificationActionRule.payloadLines(
          reader,
          head,
          notification,
          props.input,
        ),
        ...NotificationActionRule.inputLines(
          reader,
          head,
          node.id,
          props.input,
        ),
      );
    }
    return found;
  }

  /** Поля `input` — поля payload события уведомления. */
  private static payloadLines(
    reader: UiGraphReader,
    head: string,
    notification: string,
    input: Readonly<Record<string, string>>,
  ): string[] {
    const found: string[] = [];
    for (const event of reader.targets(
      notification,
      UI_EDGE_KINDS.notifiedBy,
    )) {
      const payload = reader.payloadFields(event);
      if (payload === undefined) continue;
      for (const field of Object.values(input)) {
        if (!payload.has(field)) {
          found.push(`${head}: поля ${field} нет в payload события ${event}`);
        }
      }
    }
    return found;
  }

  /** Ключи `input` — поля входа UC; обязательные поля входа получают значение. */
  private static inputLines(
    reader: UiGraphReader,
    head: string,
    id: string,
    input: Readonly<Record<string, string>>,
  ): string[] {
    const found: string[] = [];
    const keys = Object.keys(input);
    for (const ucId of reader.targets(id, UI_EDGE_KINDS.invokes)) {
      const uc = reader.uc(ucId);
      if (uc === undefined) continue;
      const schema = new JsonSchemaView(uc.input);
      if (!schema.isObject()) continue;
      const fields = new Set(schema.fields());
      for (const key of keys) {
        if (!fields.has(key)) {
          found.push(`${head}: поля ${key} нет во входе UC ${ucId}`);
        }
      }
      for (const field of schema.requiredFields()) {
        if (!keys.includes(field)) {
          found.push(
            `${head}: обязательное поле ${field} входа UC ${ucId} не получает значения`,
          );
        }
      }
    }
    return found;
  }
}
