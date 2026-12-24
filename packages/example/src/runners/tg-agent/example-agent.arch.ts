import { join } from 'node:path';
import type { ArchApp } from 'dmg-core/arch';
import { EXAMPLE_PLACES } from '../example-arch.const';
import { ExampleAgentGraph } from './example-agent.graph';

/**
 * Граф примера с агентом для `arch:check`: места слоёв и раннеры — общие с
 * остальными графами учебного проекта.
 * @see ./example-agent.arch.test.ts
 */
export const ExampleAgentArch: ArchApp = {
  ...ExampleAgentGraph,
  ...EXAMPLE_PLACES,
  graphEntry: join(import.meta.dir, 'example-agent.graph.ts'),
};
