import type { Graph, GraphRule } from 'dmg-core/graph';
import { PlugText } from '../../manifest/plug-text';
import { UiGraphReader } from '../ui-graph-reader';
import { UI_PROVIDER } from '../ui-kinds';
import type { TextItem } from './filled-texts.types';

/**
 * UI-13: тексты заполнены. Узлы поставщика `dmg-ui` и элементы их `props`
 * (исходы, выходы — описание, только если задано (R-61), заметки экрана и уведомления, локальные действия,
 * подтверждения, входы, тексты договора места): пустая строка или `TODO` в начале — нарушение. Подсказка
 * (`hint`) сторис, экрана, действия и локального действия необязательна, но
 * если задана — так же не пустая. Своя подпись ссылки уведомления на экран,
 * `done` и заметки перехватов варианта — тоже. Шаблон текста вклада и
 * «что будет» варианта — только `TODO`: пустой шаблон не показан, пустое
 * «что будет» называет UI-46. Свои слова `repeat.note` — тоже.
 */
export class FilledTextsRule implements GraphRule {
  readonly id = 'UI-13';

  private static readonly UNFILLED = /^\s*(?:TODO(?![\p{L}\p{N}_])|$)/u;

  check(graph: Graph): readonly string[] {
    const reader = new UiGraphReader(graph);
    const items = this.itemsByNode(reader);
    const found: string[] = [];
    for (const node of graph.nodes()) {
      if (node.provider !== UI_PROVIDER) continue;
      const own: TextItem[] = [
        { what: 'узла', texts: node },
        ...(items.get(node.id) ?? []),
      ];
      for (const { what, texts } of own) {
        for (const field of ['label', 'description'] as const) {
          // Описание выхода необязательно (R-61): нет — нечего проверять.
          const text = texts[field];
          if (text !== undefined && FilledTextsRule.UNFILLED.test(text)) {
            found.push(
              `${node.id}: пустой или не заполненный (TODO) ${field} у ${what}`,
            );
          }
        }
      }
    }
    return [
      ...found,
      ...this.unfilledHints(reader),
      ...this.unfilledLinkLabels(reader),
      ...this.unfilledPlugTexts(reader),
      ...this.unfilledRepeatNotes(reader),
    ];
  }

  /** Свои слова `repeat` действия, варианта и действия уведомления (D-UI-292). */
  private unfilledRepeatNotes(reader: UiGraphReader): string[] {
    return [
      // Узлы вариантов `actions()` отдаёт вместе с действиями экранов.
      ...reader.actions(),
      ...reader.notificationActions(),
    ].flatMap(({ node, props }) =>
      'repeatNote' in props &&
      props.repeatNote !== undefined &&
      FilledTextsRule.UNFILLED.test(props.repeatNote)
        ? [`${node.id}: пустой или не заполненный (TODO) repeat.note`]
        : [],
    );
  }

  /**
   * Тексты вклада по порядку: шаблоны текстов вклада, затем у каждого
   * варианта «что будет», `done` и заметки перехватов.
   */
  private unfilledPlugTexts(reader: UiGraphReader): string[] {
    const found: string[] = [];
    const todo = (text: string) =>
      FilledTextsRule.UNFILLED.test(text) && text.trim() !== '';
    for (const { node, props } of reader.plugs()) {
      for (const [name, template] of Object.entries(props.texts)) {
        const lines = PlugText.isList(template) ? template : [template];
        // Ветка (R-63) — каждый её шаблон: text, случаи, else.
        if (lines.flatMap(PlugText.templates).some(todo)) {
          found.push(`${node.id}: не заполненный (TODO) шаблон текста ${name}`);
        }
      }
    }
    for (const { node, props } of reader.variants()) {
      if (todo(props.effect)) {
        found.push(`${node.id}: не заполненный (TODO) «что будет»`);
      }
      if (
        props.done !== undefined &&
        FilledTextsRule.UNFILLED.test(props.done)
      ) {
        found.push(`${node.id}: пустой или не заполненный (TODO) done`);
      }
      for (const { error, note } of props.catches ?? []) {
        if (FilledTextsRule.UNFILLED.test(note)) {
          found.push(
            `${node.id}: пустой или не заполненный (TODO) заметка перехвата ${error}`,
          );
        }
      }
    }
    return found;
  }

  /** Свои подписи ссылок уведомления на экран (R-32 п. 1): одна подпись без описания. */
  private unfilledLinkLabels(reader: UiGraphReader): string[] {
    return reader
      .notifications()
      .flatMap(({ node, props }) =>
        Object.entries(props.linkLabels ?? {}).flatMap(([screen, label]) =>
          FilledTextsRule.UNFILLED.test(label)
            ? [
                `${node.id}: пустой или не заполненный (TODO) label у ссылки на экран ${screen}`,
              ]
            : [],
        ),
      );
  }

  /** Нарушения по подсказкам: ключа нет — всё в порядке, текст пустой — нарушение. */
  private unfilledHints(reader: UiGraphReader): string[] {
    const found: string[] = [];
    const check = (id: string, hint: string | undefined, what: string) => {
      if (hint !== undefined && FilledTextsRule.UNFILLED.test(hint)) {
        found.push(`${id}: пустой или не заполненный (TODO) hint у ${what}`);
      }
    };
    for (const { node, props } of reader.stories()) {
      check(node.id, props.hint, 'сторис');
    }
    for (const { node, props } of reader.screens()) {
      check(node.id, props.hint, 'экрана');
      for (const local of props.locals) {
        check(node.id, local.hint, `локального действия ${local.name}`);
      }
    }
    for (const { node, props } of reader.actions()) {
      check(node.id, props.hint, 'действия');
    }
    return found;
  }

  /** Элементы `props` с собственными текстами, по `id` узла; разбор — один раз. */
  private itemsByNode(reader: UiGraphReader): Map<string, TextItem[]> {
    const byNode = new Map<string, TextItem[]>();
    for (const { node, props } of reader.stories()) {
      byNode.set(
        node.id,
        props.outcomes.map((o) => ({ what: `исхода ${o.name}`, texts: o })),
      );
    }
    for (const { node, props } of reader.screens()) {
      byNode.set(node.id, [
        ...props.exits.map((e) => ({ what: `выхода ${e.name}`, texts: e })),
        ...(props.notes ?? []).map((n) => ({
          what: `заметки ${n.name}`,
          texts: n,
        })),
        ...props.locals.map((l) => ({
          what: `локального действия ${l.name}`,
          texts: l,
        })),
      ]);
    }
    for (const { node, props } of reader.notifications()) {
      byNode.set(
        node.id,
        (props.notes ?? []).map((n) => ({
          what: `заметки ${n.name}`,
          texts: n,
        })),
      );
    }
    for (const { node, props } of [...reader.actions(), ...reader.variants()]) {
      byNode.set(
        node.id,
        props.confirm === undefined
          ? []
          : [
              {
                what: 'подтверждения',
                texts: {
                  label: props.confirm,
                  description: props.confirmDescription ?? '',
                },
              },
            ],
      );
    }
    for (const { node, props } of reader.sockets()) {
      byNode.set(
        node.id,
        props.texts.map((t) => ({
          what: `текста договора ${t.name}`,
          texts: t,
        })),
      );
    }
    for (const { node, props } of reader.apps()) {
      byNode.set(
        node.id,
        props.entries.map((e) => ({ what: `входа ${e.name}`, texts: e })),
      );
    }
    return byNode;
  }
}
