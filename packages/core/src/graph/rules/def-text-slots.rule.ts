import type { Graph, GraphRule } from 'dmg-core/graph';
import { DataPath } from '../../manifest/data-path';
import { DefText } from '../../manifest/def-text';
import { PlugText } from '../../manifest/plug-text';
import { JsonSchemaView } from '../json-schema-view';
import { UiGraphReader } from '../ui-graph-reader';
import type { PlugView } from '../ui-graph-reader.types';

/** Узел JSON Schema: произвольный объект, каждый шаг сужается проверкой. */
type SchemaNode = Readonly<Record<string, unknown>>;

/** Чей текст: владелец `data` подстановок — в родительном падеже. */
type Owner = 'выхода' | 'заметки' | 'уведомления' | 'вклада';

/**
 * UI-44: подстановка `{путь}` в Def-тексте (D-UI-175) ведёт к строке или
 * числу данных — у подписи и описания выхода в его `data` (свойства экрана),
 * у подписи заметки экрана и заметки действия уведомления в её `data`
 * (свойства узла экрана или уведомления), у `reply`
 * действия уведомления в `data` уведомления (свойства узла), у текстов
 * вклада (строка и строки списка) и у «что будет», `done` и заметок отказа
 * его вариантов — в `data` вклада (свойства узла вклада). Путь
 * обходит ветви `anyOf`/`oneOf` (`DataPath.branches`): поле есть хоть в
 * одной ветви и во всех найденных — строка или число (`null` допустим).
 * Выход или заметка без `data` с подстановкой и поле с `F.sensitive` (или внутри
 * помеченного объекта) — нарушение: текст уходит в канал и его журнал.
 * @see D-UI-175
 * @see ../../../../../docs/reference/rules.md
 */
export class DefTextSlotsRule implements GraphRule {
  readonly id = 'UI-44';

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const found: string[] = [];
    for (const { node, props } of reader.screens()) {
      for (const exit of props.exits) {
        const slots = DefText.slots(`${exit.label}\n${exit.description ?? ''}`);
        found.push(
          ...DefTextSlotsRule.lines(
            `${node.id}: выход ${exit.name}`,
            slots,
            exit.data,
            'выхода',
          ),
        );
      }
      // Заметка показывает только подпись; описание — для графа и документов.
      for (const note of props.notes ?? []) {
        found.push(
          ...DefTextSlotsRule.lines(
            `${node.id}: заметка ${note.name}`,
            DefText.slots(note.label),
            note.data,
            'заметки',
          ),
        );
      }
    }
    for (const { node, props } of reader.notifications()) {
      for (const note of props.notes ?? []) {
        found.push(
          ...DefTextSlotsRule.lines(
            `${node.id}: заметка ${note.name}`,
            DefText.slots(note.label),
            note.data,
            'заметки',
          ),
        );
      }
    }
    for (const { node, props } of reader.notificationActions()) {
      if ('link' in props || node.parent === undefined) continue;
      const data = reader.notification(node.parent)?.data;
      found.push(
        ...DefTextSlotsRule.lines(
          `действие уведомления ${node.id}`,
          DefText.slots(props.reply),
          data,
          'уведомления',
        ),
      );
    }
    for (const { node, props } of reader.plugs()) {
      found.push(...DefTextSlotsRule.plugLines(reader, node.id, props));
    }
    return found;
  }

  /** Нарушения текстов вклада и текстов его вариантов по `data` вклада. */
  private static plugLines(
    reader: UiGraphReader,
    id: string,
    plug: PlugView,
  ): string[] {
    const own = Object.entries(plug.texts).map(([name, template]) => ({
      head: `${id}: текст ${name}`,
      // Ветка (R-63) — подстановки всех её шаблонов.
      text: (PlugText.isList(template) ? template : [template])
        .flatMap(PlugText.templates)
        .join('\n'),
    }));
    const variants = reader
      .variantsOf(id)
      .flatMap(({ node, props: variant }) => {
        const head = `вариант ${node.id}`;
        return [
          { head: `${head}: «что будет»`, text: variant.effect },
          ...(variant.done === undefined
            ? []
            : [{ head: `${head}: done`, text: variant.done }]),
          ...(variant.catches ?? []).map(({ error, note }) => ({
            head: `${head}: заметка ${error}`,
            text: note,
          })),
        ];
      });
    return [...own, ...variants].flatMap(({ head, text }) =>
      DefTextSlotsRule.lines(head, DefText.slots(text), plug.data, 'вклада'),
    );
  }

  /** Нарушения подстановок `slots` одного текста по схеме `data` владельца. */
  private static lines(
    head: string,
    slots: readonly string[],
    data: SchemaNode | undefined,
    owner: Owner,
  ): string[] {
    if (slots.length === 0) return [];
    if (data === undefined) {
      return slots.map(
        (path) => `${head}: подстановка {${path}} — у ${owner} нет data`,
      );
    }
    const marked = new JsonSchemaView(data)
      .markedPaths()
      .map((field) => field.path);
    return slots.flatMap((path) => {
      const issue = DefTextSlotsRule.issue(data, path, marked, owner);
      return issue === undefined ? [] : [`${head}: ${issue}`];
    });
  }

  /** Что не так с путём подстановки; годен — `undefined`. */
  private static issue(
    data: SchemaNode,
    path: string,
    marked: readonly string[],
    owner: Owner,
  ): string | undefined {
    if (marked.some((at) => path === at || path.startsWith(`${at}.`))) {
      return `подстановка {${path}} — поле с F.sensitive`;
    }
    const fields = DataPath.branches(data, path);
    if (fields.length === 0) return `пути {${path}} нет в data ${owner}`;
    return fields.every(DefTextSlotsRule.isScalar)
      ? undefined
      : `подстановка {${path}} ведёт не к строке или числу`;
  }

  /**
   * Строка или число: `type` `string`, `number`, `integer`; `enum` и `const`
   * из строк и чисел; `anyOf`/`oneOf`, где каждая ветвь — такое значение или
   * `null` (`v.nullable`), а хоть одна — не `null`.
   */
  private static isScalar(field: SchemaNode): boolean {
    const branches = Array.isArray(field.anyOf)
      ? field.anyOf
      : Array.isArray(field.oneOf)
        ? field.oneOf
        : undefined;
    if (branches !== undefined) {
      const nodes = branches.filter(
        (branch: unknown): branch is SchemaNode =>
          typeof branch === 'object' && branch !== null,
      );
      const values = nodes.filter((branch) => branch.type !== 'null');
      return (
        nodes.length === branches.length &&
        values.length > 0 &&
        values.every(DefTextSlotsRule.isScalar)
      );
    }
    if (
      field.type === 'string' ||
      field.type === 'number' ||
      field.type === 'integer'
    ) {
      return true;
    }
    if (Array.isArray(field.enum)) return field.enum.every(isPlain);
    return Object.hasOwn(field, 'const') && isPlain(field.const);
  }
}

/** Строка или число — значение, которое подстановка пишет в текст. */
function isPlain(value: unknown): boolean {
  return typeof value === 'string' || typeof value === 'number';
}
