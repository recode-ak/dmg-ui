import type { Clock, Logger } from 'dmg-core/app';

/** Куда класть учебные задачи и какой сейчас день. */
export type DemoTasksSpec = {
  readonly dataDir: string;
  readonly now: Clock;
  readonly logger: Logger;
};
