import type {
  GraphDocsContext,
  GraphDocsKind,
  GraphNode,
} from 'dmg-core/graph';
import { UiGraphReader } from './ui-graph-reader';
import { UI_NODE_KINDS } from './ui-kinds';
import type { UiStartsFromProps } from './ui-props.types';
import { UiStoryDiagram } from './ui-story-diagram';

/** Строка раздела, когда свойства узла не по схеме `dmg-ui` (ERR-06). */
export const SECTION_NOT_BY_SCHEMA =
  '_Свойства не по схеме `dmg-ui` — раздел не построен._';

/**
 * Раздел сторис (D-UI-155): «Вход» — записи `startsFrom` ссылками на источник
 * и экран, «Переходы» — диаграмма Mermaid переходов её экранов. Свойства не по
 * схеме — одна пометка вместо раздела; остальное выводит общий рендер.
 */
export class UiStoryDocs implements GraphDocsKind {
  private static readonly NO_ENTRIES = 'Входов снаружи нет.';

  readonly kind = UI_NODE_KINDS.story;

  section(node: GraphNode, context: GraphDocsContext): readonly string[] {
    const story = new UiGraphReader(context.graph).story(node.id);
    if (story === undefined) return [SECTION_NOT_BY_SCHEMA];
    return [
      '## Вход',
      `- Старт: ${context.link(story.start)}`,
      ...(story.startsFrom.length === 0
        ? [UiStoryDocs.NO_ENTRIES]
        : story.startsFrom.map((entry) =>
            UiStoryDocs.entryLine(entry, context),
          )),
      '',
      '## Переходы',
      '```mermaid',
      ...new UiStoryDiagram(context.graph).lines(node.id),
      '```',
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
      case 'action':
        return `- Действие ${context.link(entry.from)} → ${screen}`;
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
