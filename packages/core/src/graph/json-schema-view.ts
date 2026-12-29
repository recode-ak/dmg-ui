import type {
  ConditionsField,
  FieldNode,
  MarkedField,
  UnsupportedField,
} from './json-schema-view.types';

/**
 * Чтение JSON Schema, пришедшей в `props` узла графа: тип, строгость и поля
 * без `description`. Схема — произвольный объект, поэтому каждый шаг сужается
 * проверкой, а не приведением типа.
 */
export class JsonSchemaView {
  constructor(private readonly schema: Readonly<Record<string, unknown>>) {}

  /** Корень — объект (`type: 'object'`). */
  isObject(): boolean {
    return this.schema.type === 'object';
  }

  /** Лишние ключи запрещены (`additionalProperties: false`). */
  isStrict(): boolean {
    return this.isObject() && this.schema.additionalProperties === false;
  }

  /** Имена полей первого уровня. */
  fields(): string[] {
    return Object.keys(JsonSchemaView.record(this.schema.properties));
  }

  /**
   * Поля первого уровня, которые есть у любого значения схемы: у объекта —
   * его поля, у `anyOf` / `oneOf` (вариант, объединение) — общие для всех
   * веток, в порядке первой.
   */
  commonFields(): string[] {
    const branches = this.schema.anyOf ?? this.schema.oneOf;
    if (!Array.isArray(branches)) return this.fields();
    const [first, ...rest] = branches.map((branch) =>
      new JsonSchemaView(JsonSchemaView.record(branch)).commonFields(),
    );
    return (first ?? []).filter((name) =>
      rest.every((fields) => fields.includes(name)),
    );
  }

  /**
   * Поле `name` — объект или массив при любом значении схемы: во всех ветках
   * `anyOf` / `oneOf` самой схемы и поля. Вид не выводится или в ветках
   * разный, поля где-то нет — `false`.
   */
  compound(name: string): boolean {
    return JsonSchemaView.variants(this.schema).every((branch) => {
      const field = JsonSchemaView.record(branch.properties)[name];
      return (
        JsonSchemaView.isRecord(field) &&
        JsonSchemaView.variants(field).every(
          ({ type }) => type === 'object' || type === 'array',
        )
      );
    });
  }

  /**
   * Пути полей без `description`: обход `properties` и `items` рекурсивно,
   * путь — имена через точку, элемент массива — `[]`.
   */
  undescribed(prefix = ''): string[] {
    const found: string[] = [];
    const properties = JsonSchemaView.record(this.schema.properties);
    for (const [name, child] of Object.entries(properties)) {
      if (!JsonSchemaView.isRecord(child)) continue;
      const path = prefix === '' ? name : `${prefix}.${name}`;
      if (!JsonSchemaView.hasText(child.description)) found.push(path);
      found.push(...new JsonSchemaView(child).undescribed(path));
    }
    const items = this.schema.items;
    if (JsonSchemaView.isRecord(items)) {
      found.push(...new JsonSchemaView(items).undescribed(`${prefix}[]`));
    }
    return found;
  }

  /**
   * Пути чувствительных полей (`F.sensitive`, он же в `F.secret`) с
   * `examples`: обход полей — `walk`, метка и пример ищутся в ветках, путь —
   * как у `undescribed`.
   */
  sensitiveWithExamples(): string[] {
    const found = new Set<string>();
    for (const field of this.walk()) {
      if (JsonSchemaView.mark(field.node) === undefined) continue;
      const branches = JsonSchemaView.variants(field.node);
      if (branches.some((branch) => branch.examples !== undefined)) {
        found.add(field.path);
      }
    }
    return [...found];
  }

  /**
   * Поля первого уровня с условием видимости: имя и сырое значение `when` из
   * `properties` (он же `v.metadata({ when })` в схеме). Разбор — дело
   * правила; чужие формы не бросают. Обёртка `null` разворачивается: у
   * `v.nullish` и `v.optional(v.nullable(...))` метка лежит в ветке `anyOf`.
   */
  conditions(): ConditionsField[] {
    const found: ConditionsField[] = [];
    for (const [name, child] of Object.entries(
      JsonSchemaView.record(this.schema.properties),
    )) {
      if (!JsonSchemaView.isRecord(child)) continue;
      const field = JsonSchemaView.unwrapNull(child);
      if (!Object.hasOwn(field, 'when')) continue;
      found.push({ field: name, when: field.when });
    }
    return found;
  }

  /**
   * Имена полей первого уровня с признаком секрета (`secret: true`) — хоть в
   * одной ветке `anyOf` / `oneOf`.
   */
  secretFields(): string[] {
    return this.markedPaths()
      .filter(
        ({ path, mark }) =>
          mark === 'secret' && !path.includes('.') && !path.includes('[]'),
      )
      .map(({ path }) => path);
  }

  /**
   * Пути полей с меткой `F.sensitive` или `F.secret`: обход `properties` и
   * `items` рекурсивно, путь — как у `undescribed`; `anyOf` / `oneOf`
   * разворачиваются — метка хоть в одной ветке помечает поле (при сомнении
   * скрыть, как `SchemaMark.at` ядра). `F.secret` ставит обе метки: путь
   * называется один раз, секретом.
   */
  markedPaths(): MarkedField[] {
    const found = new Map<string, MarkedField>();
    for (const field of this.walk()) {
      const mark = JsonSchemaView.mark(field.node);
      if (mark === undefined) continue;
      if (found.get(field.path)?.mark === 'secret') continue;
      found.set(field.path, { path: field.path, mark });
    }
    return [...found.values()];
  }

  /** Имена полей, которые схема требует (`required` JSON Schema). */
  requiredFields(): readonly string[] {
    const required = this.schema.required;
    if (!Array.isArray(required)) return [];
    return required.filter((name): name is string => typeof name === 'string');
  }

  /**
   * Поля первого уровня вида `array` или `object`: ввода человека для них
   * нет. Массив строк — множественный выбор, он допустим. `anyOf` / `oneOf` /
   * `$ref` не разбираются.
   */
  unsupportedFields(): UnsupportedField[] {
    const found: UnsupportedField[] = [];
    const properties = JsonSchemaView.record(this.schema.properties);
    for (const [name, child] of Object.entries(properties)) {
      if (!JsonSchemaView.isRecord(child)) continue;
      if (child.type === 'object') {
        found.push({ name, kind: 'object' });
        continue;
      }
      if (child.type === 'array' && !JsonSchemaView.stringItems(child)) {
        found.push({ name, kind: 'array' });
      }
    }
    return found;
  }

  /**
   * Поля схемы по путям: `properties` и `items` рекурсивно, ветки `anyOf` /
   * `oneOf` — те же поля по своим путям. Порядок — порядок ключей и полей
   * ветки; чужие формы пропускаются.
   */
  private walk(prefix = ''): FieldNode[] {
    return JsonSchemaView.fieldsOf(this.schema, prefix);
  }

  private static fieldsOf(
    node: Record<string, unknown>,
    prefix: string,
  ): FieldNode[] {
    const found: FieldNode[] = [];
    for (const branch of JsonSchemaView.variants(node)) {
      for (const [name, child] of Object.entries(
        JsonSchemaView.record(branch.properties),
      )) {
        if (!JsonSchemaView.isRecord(child)) continue;
        const path = prefix === '' ? name : `${prefix}.${name}`;
        found.push({ path, node: child });
        found.push(...JsonSchemaView.fieldsOf(child, path));
      }
      const items = branch.items;
      if (JsonSchemaView.isRecord(items)) {
        const path = `${prefix}[]`;
        found.push({ path, node: items });
        found.push(...JsonSchemaView.fieldsOf(items, path));
      }
    }
    return found;
  }

  /**
   * Ветки схемы под `anyOf` / `oneOf`, включая вложенные обёртки; нет
   * веток — сама схема. Ветка не по форме пропускается.
   */
  private static variants(
    node: Record<string, unknown>,
  ): Record<string, unknown>[] {
    const branches = node.anyOf ?? node.oneOf;
    if (!Array.isArray(branches)) return [node];
    const known = branches.filter((branch): branch is Record<string, unknown> =>
      JsonSchemaView.isRecord(branch),
    );
    if (known.length === 0) return [node];
    return known.flatMap((branch) => JsonSchemaView.variants(branch));
  }

  /**
   * Метка поля: `secret` сильнее `sensitive` (`F.secret` ставит обе), метка
   * считается найденной, если она есть хоть в одной ветке.
   */
  private static mark(
    node: Record<string, unknown>,
  ): MarkedField['mark'] | undefined {
    const branches = JsonSchemaView.variants(node);
    if (branches.some((branch) => branch.secret === true)) return 'secret';
    if (branches.some((branch) => branch.sensitive === true))
      return 'sensitive';
    return undefined;
  }

  /**
   * Схема поля без обёртки `null`: `anyOf` из двух веток, где одна —
   * `{ type: 'null' }`, разворачивается в другую. Прочие `anyOf` не трогаются.
   */
  private static unwrapNull(
    field: Record<string, unknown>,
  ): Record<string, unknown> {
    const branches = field.anyOf;
    if (!Array.isArray(branches) || branches.length !== 2) return field;
    const empty = branches.filter((branch) => JsonSchemaView.isNull(branch));
    if (empty.length !== 1) return field;
    const [other] = branches.filter((branch) => !JsonSchemaView.isNull(branch));
    return JsonSchemaView.isRecord(other) ? other : field;
  }

  /** Ветка `anyOf`, которая допускает только `null`. */
  private static isNull(branch: unknown): boolean {
    return JsonSchemaView.isRecord(branch) && branch.type === 'null';
  }

  /** `items` — `type: 'string'`: массив строк и `picklist` — выбор вариантов. */
  private static stringItems(field: Record<string, unknown>): boolean {
    const items = field.items;
    return JsonSchemaView.isRecord(items) && items.type === 'string';
  }

  private static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private static record(value: unknown): Record<string, unknown> {
    return JsonSchemaView.isRecord(value) ? value : {};
  }

  private static hasText(value: unknown): boolean {
    return typeof value === 'string' && value.trim() !== '';
  }
}
