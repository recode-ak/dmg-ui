import type { Graph, GraphRule } from 'dmg-core/graph';
import { DataPath } from '../../manifest/data-path';
import { PlugText } from '../../manifest/plug-text';
import type { PlugTextLine } from '../../manifest/plug-text.types';
import { UiGraphReader } from '../ui-graph-reader';

/** Узел JSON Schema: произвольный объект, каждый шаг сужается проверкой. */
type SchemaNode = Readonly<Record<string, unknown>>;

/** Значения поля для `by`: перечень строками или открытое множество. */
type Values =
  | { readonly kind: 'listed'; readonly values: readonly string[] }
  | { readonly kind: 'open' }
  | { readonly kind: 'wrong' };

/**
 * UI-50 (R-63): ветка текста вклада сходится со схемой `data` вклада. Путь
 * `when` и `by` есть хоть в одной ветви схемы (`DataPath.branches`). Поле
 * `by` — строка, число, логическое, `enum` или `const` из них (`null`
 * допустим); ключ случая — значение поля (у логического — `true`, `false`);
 * перечень значений без `else` покрыт целиком. У строки и числа без перечня
 * ключи любые, `else` не нужен.
 * @see ../../../../../docs/reference/rules.md
 */
export class PlugTextBranchRule implements GraphRule {
  readonly id = 'UI-50';

  check(graph: Graph): readonly string[] {
    const found: string[] = [];
    for (const { node, props } of new UiGraphReader(graph).plugs()) {
      for (const [name, template] of Object.entries(props.texts)) {
        const head = `${node.id}: текст ${name}`;
        const lines = PlugText.isList(template) ? template : [template];
        for (const line of lines) {
          found.push(
            ...PlugTextBranchRule.issues(line, props.data).map(
              (issue) => `${head}: ${issue}`,
            ),
          );
        }
      }
    }
    return found;
  }

  /** Нарушения одной строки: у шаблона без ветки — нет. */
  private static issues(line: PlugTextLine, data: unknown): string[] {
    const path = PlugText.path(line);
    if (path === undefined || typeof line === 'string') return [];
    const fields = DataPath.branches(data, path);
    if (fields.length === 0) {
      return [`ветка по {${path}} — пути нет в data вклада`];
    }
    if ('when' in line) return [];
    const values = PlugTextBranchRule.values(fields);
    if (values.kind === 'wrong') {
      return [`ветка по {${path}} — поле не строка, число или логическое`];
    }
    if (values.kind === 'open') return [];
    const keys = Object.keys(line.cases);
    const stray = keys
      .filter((key) => !values.values.includes(key))
      .map((key) => `случай «${key}» — не значение поля {${path}}`);
    const missed = values.values.filter((value) => !keys.includes(value));
    return line.else === undefined && missed.length > 0
      ? [
          ...stray,
          `ветка по {${path}} без else не покрывает ${missed.map((m) => `«${m}»`).join(', ')}`,
        ]
      : stray;
  }

  /** Значения поля по всем ветвям схемы: открытое множество поглощает перечни. */
  private static values(fields: readonly SchemaNode[]): Values {
    const listed: string[] = [];
    for (const field of fields.flatMap(PlugTextBranchRule.leaves)) {
      if (field.type === 'null') continue;
      const own = PlugTextBranchRule.own(field);
      if (own.kind !== 'listed') return own;
      for (const value of own.values) {
        if (!listed.includes(value)) listed.push(value);
      }
    }
    return { kind: 'listed', values: listed };
  }

  /** Значения одного листа схемы. */
  private static own(field: SchemaNode): Values {
    if (field.type === 'boolean') {
      return { kind: 'listed', values: ['true', 'false'] };
    }
    if (Array.isArray(field.enum)) {
      const keys = field.enum.map(PlugText.key);
      return keys.every((key) => key !== undefined)
        ? { kind: 'listed', values: keys as string[] }
        : { kind: 'wrong' };
    }
    if (Object.hasOwn(field, 'const')) {
      const key = PlugText.key(field.const);
      return key === undefined
        ? { kind: 'wrong' }
        : { kind: 'listed', values: [key] };
    }
    return field.type === 'string' ||
      field.type === 'number' ||
      field.type === 'integer'
      ? { kind: 'open' }
      : { kind: 'wrong' };
  }

  /** Листья `anyOf`/`oneOf` узла; узел без ветвей — сам. */
  private static leaves(field: SchemaNode): SchemaNode[] {
    const branches = Array.isArray(field.anyOf)
      ? field.anyOf
      : Array.isArray(field.oneOf)
        ? field.oneOf
        : undefined;
    if (branches === undefined) return [field];
    return branches
      .filter(
        (branch: unknown): branch is SchemaNode =>
          typeof branch === 'object' && branch !== null,
      )
      .flatMap(PlugTextBranchRule.leaves);
  }
}
