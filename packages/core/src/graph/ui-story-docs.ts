import type { GraphDocsContext, GraphNode } from 'dmg-core/graph';
import type { UiCode } from './ui-code';
import { UiCodedDocs } from './ui-coded-docs';
import { UiGraphReader } from './ui-graph-reader';
import { UI_NODE_KINDS } from './ui-kinds';
import type { UiStartsFromProps } from './ui-props.types';
import { SECTION_NOT_BY_SCHEMA } from './ui-story-docs.const';
import { UiStoryMoves } from './ui-story-moves';

/**
 * Раздел сторис (D-UI-156): «Вход» — старт и записи `startsFrom`
 * ссылками на источник и экран, «Переходы» — список переходов её экранов
 * (`UiStoryMoves`); переходов нет — раздела «Переходы» нет. `start` и
 * `startsFrom` раздел выводит сам (`owns`), в «Свойствах» их нет. Свойства не
 * по схеме — одна пометка вместо раздела; остальное выводит общий рендер.
 */
export class UiStoryDocs extends UiCodedDocs {
  private static readonly NO_ENTRIES = 'Входов снаружи нет.';

  readonly owns: readonly string[] = ['start', 'startsFrom'];

  constructor(codes: UiCode) {
    super(UI_NODE_KINDS.story, codes);
  }

  section(node: GraphNode, context: GraphDocsContext): readonly string[] {
    const story = new UiGraphReader(context.graph).story(node.id);
    if (story === undefined) return [SECTION_NOT_BY_SCHEMA];
    const moves = new UiStoryMoves(context).lines(node.id);
    return [
      '## Вход',
      '',
      `- Старт: ${context.link(story.start)}`,
      ...(story.startsFrom.length === 0
        ? ['', UiStoryDocs.NO_ENTRIES]
        : story.startsFrom.map((entry) =>
            UiStoryDocs.entryLine(entry, context),
          )),
      ...(moves.length === 0 ? [] : ['', '## Переходы', '', ...moves]),
    ];
  }

  /** Строка записи `startsFrom`; порядок записей задан графом, не разделом. */
  private static entryLine(
    entry: UiStartsFromProps,
    context: GraphDocsContext,
  ): string {
    const screen = context.link(entry.screen);
    switch (entry.via) {
      case 'entry':
        return `- Вход приложения ${context.link(entry.from)} (\`${entry.name}\`) → ${screen}`;
      case 'notification':
        return `- Уведомление ${context.link(entry.from)}, событие ${context.link(entry.event)} → ${screen}`;
      case 'action': {
        const host = context.graph.node(entry.from)?.parent;
        const action = context.link(entry.from);
        return host === undefined
          ? `- Действие ${action} → ${screen}`
          : `- Действие ${action} на экране ${context.link(host)} → ${screen}`;
      }
      case 'variant':
        return `- Вариант ${context.link(entry.from)} на экране ${context.link(entry.host)} → ${screen}`;
      case 'redirect':
        return `- Исход сторис ${context.link(entry.from)} → ${screen}`;
      default:
        return UiStoryDocs.unknownEntry(entry);
    }
  }

  /** Вид входа, которого раздел не знает (ERR-06). */
  private static unknownEntry(entry: never): never {
    throw new Error(
      `UiStoryDocs: неизвестный вид входа ${String((entry as { via?: unknown }).via)}`,
    );
  }
}
