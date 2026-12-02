import type {
  ConditionsField,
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
   * Пути чувствительных полей (`sensitive: true`), у которых есть `examples`:
   * обход `properties` и `items` рекурсивно, путь — как у `undescribed`.
   * Обёртки `anyOf` / `oneOf` не разбираются.
   */
  sensitiveWithExamples(prefix = ''): string[] {
    const found: string[] = [];
    const properties = JsonSchemaView.record(this.schema.properties);
    for (const [name, child] of Object.entries(properties)) {
      if (!JsonSchemaView.isRecord(child)) continue;
      const path = prefix === '' ? name : `${prefix}.${name}`;
      if (child.sensitive === true && child.examples !== undefined) {
        found.push(path);
      }
      found.push(...new JsonSchemaView(child).sensitiveWithExamples(path));
    }
    const items = this.schema.items;
    if (JsonSchemaView.isRecord(items)) {
      const path = `${prefix}[]`;
      if (items.sensitive === true && items.examples !== undefined) {
        found.push(path);
      }
      found.push(...new JsonSchemaView(items).sensitiveWithExamples(path));
    }
    return found;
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

  /** Имена полей первого уровня с признаком секрета (`secret: true`). */
  secretFields(): string[] {
    const found: string[] = [];
    for (const [name, child] of Object.entries(
      JsonSchemaView.record(this.schema.properties),
    )) {
      if (!JsonSchemaView.isRecord(child)) continue;
      if (JsonSchemaView.unwrapNull(child).secret === true) found.push(name);
    }
    return found;
  }

  /**
   * Пути полей с меткой (`sensitive: true` или `secret: true`): обход
   * `properties` и `items` рекурсивно, путь — как у `undescribed`. Обёртки
   * `anyOf` / `oneOf` не разбираются.
   */
  markedPaths(mark: 'sensitive' | 'secret', prefix = ''): string[] {
    const found: string[] = [];
    const properties = JsonSchemaView.record(this.schema.properties);
    for (const [name, child] of Object.entries(properties)) {
      if (!JsonSchemaView.isRecord(child)) continue;
      const path = prefix === '' ? name : `${prefix}.${name}`;
      if (child[mark] === true) found.push(path);
      found.push(...new JsonSchemaView(child).markedPaths(mark, path));
    }
    const items = this.schema.items;
    if (JsonSchemaView.isRecord(items)) {
      const path = `${prefix}[]`;
      if (items[mark] === true) found.push(path);
      found.push(...new JsonSchemaView(items).markedPaths(mark, path));
    }
    return found;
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
