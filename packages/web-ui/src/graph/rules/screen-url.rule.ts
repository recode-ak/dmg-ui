import type { Graph, GraphRule } from 'dmg-core/graph';
import { PageParams } from '../../url/page-params';
import { PagePath } from '../../url/page-path';
import { PageGraphReader } from '../page-graph-reader';

/**
 * PG-07: экран приложений поставщика выражается в URL — имена модуля и экрана годятся для
 * общего пути, параметры — строка, целое или булево. Тексты причин — из
 * `PagePath.common` и `PageParams.read`; строка по экрану, а не по приложению;
 * экран вне этих приложений не проверяется (D-UI-284); не бросает.
 */
export class ScreenUrlRule implements GraphRule {
  readonly id = 'PG-07';

  constructor(private readonly apps: readonly string[]) {}

  check(graph: Graph): readonly string[] {
    return new PageGraphReader(graph).screensOf(this.apps).flatMap((screen) => {
      const common = PagePath.common(screen.id, screen.module, screen.name);
      const params = PageParams.read(screen.id, screen.params);
      return [
        ...(common.ok ? [] : [common.error]),
        ...(params.ok ? [] : params.error),
      ];
    });
  }
}
