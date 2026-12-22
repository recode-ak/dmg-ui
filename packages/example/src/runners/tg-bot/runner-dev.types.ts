import type { Clock } from 'dmg-core/app';
import type { RunnerApp } from './runner-app';
import type { RunnerAppSpec } from './runner-app.types';
import type { RunnerBot } from './runner-bot';
import type { RunnerDev } from './runner-dev';

/**
 * Сборка dev-режима раннера (D-UI-213): dev-аккаунт, порты и каталог данных
 * сборки; люди и часы сборки даёт dev-режим.
 */
export type RunnerDevSpec = Pick<
  RunnerAppSpec,
  'bus' | 'logger' | 'dataDir'
> & {
  /** id dev-аккаунта (`EXAMPLE_TG_DEV`). */
  readonly dev: number;
  /** Часы без сдвига; нет — системные (в тесте — часы мира). */
  readonly now?: Clock;
};

/** Сборка раннера с часами dev-режима и сам dev-режим над ней. */
export type RunnerDevAssembly = {
  readonly app: RunnerApp;
  readonly dev: RunnerDev;
};

/** Узел над портом с перенаправлением и приёмник опроса перед ним. */
export type RunnerDevConnection<N> = {
  readonly node: N;
  readonly target: Pick<RunnerBot, 'receive'>;
};
