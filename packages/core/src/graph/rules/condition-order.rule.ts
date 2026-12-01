import type { Graph, GraphRule } from 'dmg-core/graph';
import { FieldConditions } from '../../schema/field-conditions';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';

/**
 * UI-40: условие видимости поля ссылается только на поле выше по порядку.
 * Порядок полей — порядок ключей `properties` JSON Schema входа. Ссылка на
 * себя, на поле ниже, на несуществующее и на секрет — нарушение: скрытое
 * поле не может управлять тем, что видно, а секрет не участвует в условиях.
 * Третий вид — условное поле обязательно в схеме: поле с условием объявляют
 * необязательным (`v.optional`, `v.exact_optional`, `v.nullish`), иначе
 * сервер потребует его, пока оно скрыто. Разбирает условие
 * `FieldConditions`, объявляет — `fieldWhen`.
 */
export class ConditionOrderRule implements GraphRule {
  readonly id = 'UI-40';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    const add = (id: string, name: string, schema: Record<string, unknown>) => {
      const view = new JsonSchemaView(schema);
      const order = view.fields();
      const required = new Set(view.requiredFields());
      const secrets = new Set(view.secretFields());
      for (const { field, when } of view.conditions()) {
        const where = `${id}: условие поля ${field} схемы ${name}`;
        if (required.has(field)) {
          found.push(
            `${where}: условное поле должно быть необязательным в схеме`,
          );
        }
        const condition = FieldConditions.parse(when);
        if (condition === undefined) {
          found.push(`${where} не разобрано`);
          continue;
        }
        for (const ref of FieldConditions.refs(condition)) {
          if (secrets.has(ref)) {
            found.push(`${where} ссылается на секрет ${ref}`);
            continue;
          }
          if (
            !order.includes(ref) ||
            order.indexOf(ref) >= order.indexOf(field)
          ) {
            found.push(
              `${where} ссылается на ${ref}, которого нет выше по порядку полей`,
            );
          }
        }
      }
    };
    const screens = new Map(reader.screens().map((s) => [s.node.id, s]));
    const actions = new Map(reader.actions().map((a) => [a.node.id, a]));
    for (const node of graph.nodes()) {
      const screen = screens.get(node.id);
      if (screen) {
        for (const local of screen.props.locals) {
          if (local.input)
            add(node.id, `local.${local.name}.input`, local.input);
        }
      }
      const input = actions.get(node.id)?.props.input;
      if (input) add(node.id, 'input', input);
    }
    return found;
  }
}
