import type { Graph, GraphRule } from 'dmg-core/graph';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_EDGE_KINDS } from '../ui-kinds';

/** Чьи записи проверяются: экран с параметрами или вклад с `given` места. */
type Owner = {
  readonly id: string;
  readonly title: string;
  /** Схема, с полями которой сверяются ключи `params`. */
  readonly keys: JsonSchemaView;
  /** Чем поле этой схемы зовётся в тексте нарушения. */
  readonly keyName: string;
};

const COMPOUND =
  'объект или массив: значения сравниваются через === и не совпадут';

/**
 * UI-17: запись `refresh` экрана и вклада согласована с ним и с событием:
 * ключ `params` — параметр экрана или поле `given` места, значение и
 * `subject` — поля payload, обе стороны сравнения — не объект и не массив,
 * запись не пуста.
 */
export class RefreshRecordRule implements GraphRule {
  readonly id = 'UI-17';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    return RefreshRecordRule.owners(reader).flatMap((owner) =>
      reader
        .targets(owner.id, UI_EDGE_KINDS.refreshedBy)
        .flatMap((event) => RefreshRecordRule.event(reader, owner, event)),
    );
  }

  private static owners(reader: UiGraphReader): Owner[] {
    const screens = reader.screens().map(({ node, props }) => ({
      id: node.id,
      title: `экран ${node.id}`,
      keys: new JsonSchemaView(props.params),
      keyName: 'параметр экрана',
    }));
    const given = new Map(
      reader
        .sockets()
        .map(({ node, props }) => [node.id, new JsonSchemaView(props.given)]),
    );
    const plugs = reader.plugs().flatMap(({ node }) => {
      // Места вклада нет в наборе — это нарушение UI-45.
      const keys = given.get(reader.socketOf(node.id) ?? '');
      return keys === undefined
        ? []
        : [
            {
              id: node.id,
              title: `вклад ${node.id}`,
              keys,
              keyName: 'поле given места',
            },
          ];
    });
    return [...screens, ...plugs];
  }

  /** Нарушения записей одного события у одного владельца. */
  private static event(
    reader: UiGraphReader,
    { id, title, keys, keyName }: Owner,
    event: string,
  ): string[] {
    const found: string[] = [];
    const own = keys.fields();
    const fields = reader.payloadFields(event);
    const payload = reader.payloadSchema(event);
    const head = `${title}: запись refresh события ${event}`;
    const records = reader.refreshRecords(id, event)?.records ?? [];
    for (const { params, subject, any } of records) {
      const pairs = Object.entries(params);
      if (pairs.length === 0 && subject === undefined && !any) {
        found.push(`${head}: запись без params, subject и any`);
      }
      for (const [key] of pairs) {
        if (!own.includes(key)) {
          found.push(`${head}: ключ ${key} не ${keyName}`);
        } else if (keys.compound(key)) {
          found.push(`${head}: ключ ${key} — ${COMPOUND}`);
        }
      }
      const values = Object.values(params);
      for (const field of subject === undefined
        ? values
        : [...values, subject]) {
        if (fields && !fields.has(field)) {
          found.push(`${head}: поля ${field} нет в payload события ${event}`);
        } else if (payload?.compound(field)) {
          found.push(`${head}: поле ${field} события — ${COMPOUND}`);
        }
      }
    }
    return found;
  }
}
