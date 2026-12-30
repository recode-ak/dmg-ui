import { join } from 'node:path';
import type { ArchApp } from 'dmg-core/arch';
import { EXAMPLE_PLACES } from '../example-arch.const';
import { ExampleWebAppGraph } from './example-web-app.graph';

/**
 * Граф учебного web-приложения для `arch:check`: состав — из входа графа
 * `ExampleWebAppGraph`, места слоёв и раннеры — общие с графом `dialog`.
 * @see ./example-web-app.arch.test.ts
 */
export const ExampleWebAppArch: ArchApp = {
  ...ExampleWebAppGraph,
  ...EXAMPLE_PLACES,
  graphEntry: join(import.meta.dir, 'example-web-app.graph.ts'),
};
