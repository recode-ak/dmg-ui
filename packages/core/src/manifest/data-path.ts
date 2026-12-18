// Путь через точку по данным экрана (`data`): одно правило обхода для
// действия-ссылки (адрес по `ActionSpec.link`, D-UI-168) и действия строки
// (список по `RowSpec.list`). Шаг — ключ объекта или номер элемента массива.
// Тот же путь по JSON Schema данных (`schema`, `branches`) — для правил графа
// UI-38, UI-43.

/** Узел JSON Schema: произвольный объект, каждый шаг сужается проверкой. */
type SchemaNode = Readonly<Record<string, unknown>>;

/** Объект (не массив и не `null`) — узел схемы; иначе `undefined`. */
function node(value: unknown): SchemaNode | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as SchemaNode)
    : undefined;
}

/**
 * Обход пути: нет поля на шаге — `undefined`, дальше не идём; родитель шага
 * не объект (и `null`) — ответ `misshapen`.
 */
function walk(
  data: unknown,
  path: string,
  misshapen: () => undefined,
): unknown {
  let at: unknown = data;
  for (const step of path.split('.')) {
    if (at === undefined) return undefined;
    if (typeof at !== 'object' || at === null) return misshapen();
    at = (at as Readonly<Record<string, unknown>>)[step];
  }
  return at;
}

/**
 * Значение по пути в данных экрана.
 * @see D-UI-168
 * @see data-path.test.ts
 */
export const DataPath = {
  /** Значение по пути; нет поля или родитель не объект (и `null`) — `undefined`. */
  value(data: unknown, path: string): unknown {
    return walk(data, path, () => undefined);
  },

  /**
   * Заполненная строка по пути — адрес действия-ссылки: непустая строка как
   * есть, иначе (пустая строка, `null`, не строка, нет поля) — `undefined`.
   * Адрес здесь не проверяется — его проверяет край канала.
   */
  filled(data: unknown, path: string): string | undefined {
    const value = DataPath.value(data, path);
    return typeof value === 'string' && value !== '' ? value : undefined;
  },

  /**
   * Строгий обход: родитель шага не объект (и `null`) — бросок `defect()`;
   * у данных, проверенных схемой, так не бывает — это дефект. Нет поля на
   * шаге — `undefined`, как у `value`.
   */
  strict(data: unknown, path: string, defect: () => Error): unknown {
    return walk(data, path, () => {
      throw defect();
    });
  },

  /**
   * Копия данных с `value` на пути: копируются объекты вдоль пути, поле
   * последнего шага заменяется или ставится. Родитель шага не объект (нет,
   * `null`, массив, строка) — `undefined`. Шаг — собственное поле копии,
   * ключ прототипа его не меняет; `value` — не `undefined`. Для превью
   * вклада на хозяине (D-UI-205).
   */
  put(data: unknown, path: string, value: unknown): unknown {
    const [step, ...rest] = path.split('.');
    const parent = node(data);
    if (parent === undefined || step === undefined) return undefined;
    const next =
      rest.length === 0
        ? value
        : DataPath.put(
            Object.hasOwn(parent, step) ? parent[step] : undefined,
            rest.join('.'),
            value,
          );
    if (next === undefined) return undefined;
    const copy: Record<string, unknown> = { ...parent };
    Object.defineProperty(copy, step, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return copy;
  },

  /**
   * Путь не годится для обхода: пустой или с пустым шагом (`a..b`, `.a`,
   * `a.`). Такой путь бросает конструктор действия-ссылки.
   */
  malformed(path: string): boolean {
    return path.split('.').some((step) => step === '');
  },

  /**
   * Узел JSON Schema по пути: шаг — собственное поле `properties` узла (ключи
   * прототипа вроде `__proto__` — не поля). Необязательный родитель допустим
   * (обязательность лежит в `required`, а не в узле); `items` и `$ref` не
   * обходятся. `anyOf` родителя обходится только с `nullable: true` и только
   * из одной объектной ветки и `null` (`v.nullable`, `v.nullish`); опция
   * оставлена ради совместимости входа `dmg-ui` — UI-43 идёт через
   * `branches`. У строк (UI-38) такой родитель — дефект, обход без опции.
   * Конечный узел не разворачивается. Пути нет — `undefined`.
   */
  schema(
    schema: unknown,
    path: string,
    options: { readonly nullable?: boolean } = {},
  ): SchemaNode | undefined {
    let at = node(schema);
    for (const step of path.split('.')) {
      const parent = options.nullable === true ? orNull(at) : at;
      const fields = node(parent?.properties);
      at =
        fields !== undefined && Object.hasOwn(fields, step)
          ? node(fields[step])
          : undefined;
      if (at === undefined) return undefined;
    }
    return at;
  },

  /**
   * Узлы JSON Schema по пути через ветви: родитель шага с `anyOf` или
   * `oneOf` (`v.variant`, `v.union`, `v.nullable` объекта) разворачивается
   * во все ветви, в том числе вложенные; шаг берётся из каждой объектной
   * ветви, где поле есть (ветви без поля и `null` пропускаются). Ответ — узлы
   * всех ветвей по порядку; пути нет ни в одной — пусто. Для ссылки (UI-43):
   * ветвь без поля — данные без адреса, ссылки нет. Конечный узел не
   * разворачивается, `items`, `allOf` и `$ref` не обходятся.
   */
  branches(schema: unknown, path: string): readonly SchemaNode[] {
    let at = defined([node(schema)]);
    for (const step of path.split('.')) {
      at = at.flatMap(unfolded).flatMap((parent) => {
        const fields = node(parent.properties);
        return fields !== undefined && Object.hasOwn(fields, step)
          ? defined([node(fields[step])])
          : [];
      });
    }
    return at;
  },
} as const;

/** Узлы без пропусков. */
function defined(nodes: readonly (SchemaNode | undefined)[]): SchemaNode[] {
  return nodes.filter((at): at is SchemaNode => at !== undefined);
}

/** Ветви узла `anyOf`/`oneOf`, развёрнутые до листьев; узел без ветвей — сам. */
function unfolded(at: SchemaNode): SchemaNode[] {
  const branches = Array.isArray(at.anyOf)
    ? at.anyOf
    : Array.isArray(at.oneOf)
      ? at.oneOf
      : undefined;
  return branches === undefined
    ? [at]
    : defined(branches.map(node)).flatMap(unfolded);
}

/**
 * Объектная ветка `anyOf` из ровно двух веток — объекта и `null`
 * (`v.nullable`/`v.nullish` объекта); иначе узел как есть.
 */
function orNull(at: SchemaNode | undefined): SchemaNode | undefined {
  const branches = Array.isArray(at?.anyOf) ? at.anyOf.map(node) : [];
  if (branches.length !== 2) return at;
  const objects = branches.filter((branch) => branch?.type === 'object');
  const nulls = branches.filter((branch) => branch?.type === 'null');
  return objects.length === 1 && nulls.length === 1 ? objects[0] : at;
}
