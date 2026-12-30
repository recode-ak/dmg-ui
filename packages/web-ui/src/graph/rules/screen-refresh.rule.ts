import type { Graph, GraphRule } from 'dmg-core/graph';
import { PageGraphReader } from '../page-graph-reader';
import type { PageReaderNode } from '../page-graph-reader.types';

const KIND_NAMES = { screen: 'экран', plug: 'вклад' } as const;

/**
 * PG-09: экран приложения страничного канала и вклад в его месте читают query
 * агрегата, который меняется событиями, — называют `refresh` или прямо
 * отказываются (`refresh: { never: 'почему' }`). Страница живёт долго, и без
 * этого человек молча смотрит на старое. Какое событие нужно, правило не
 * судит; агрегат без `emits` не видит.
 */
export class ScreenRefreshRule implements GraphRule {
  readonly id = 'PG-09';

  constructor(private readonly apps: readonly string[]) {}

  check(graph: Graph): readonly string[] {
    const reader = new PageGraphReader(graph);
    return reader
      .readers(this.apps)
      .filter(({ declared }) => !declared)
      .flatMap((node) => ScreenRefreshRule.node(reader, node));
  }

  /** Строки одного экрана или вклада: по строке на query и агрегат. */
  private static node(
    reader: PageGraphReader,
    { id, kind, reads }: PageReaderNode,
  ): string[] {
    return reads.flatMap((query) =>
      reader.touched(query).flatMap((aggregate) => {
        const events = [
          ...new Set(
            reader.changes(aggregate).map((e) => ScreenRefreshRule.name(e)),
          ),
        ];
        return events.length === 0
          ? []
          : [
              `${KIND_NAMES[kind]} ${id} читает ${ScreenRefreshRule.name(query)}, а ${ScreenRefreshRule.name(aggregate)} меняют события ${events.join(', ')}: назови refresh или refresh: { never: 'почему' }`,
            ];
      }),
    );
  }

  /** Имя узла домена: последний сегмент `id`. */
  private static name(id: string): string {
    return id.slice(id.lastIndexOf('/') + 1);
  }
}
