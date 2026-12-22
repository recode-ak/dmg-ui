import type { Clock } from 'dmg-core/app';
import type { ServerContext } from 'dmg-ui/server';

/**
 * Сборка примера: порты контекста, каталог данных и люди учебного мира —
 * uuid пользователей и их id Telegram по порядку.
 */
export type RunnerAppSpec = {
  readonly bus: ServerContext['bus'];
  readonly logger: ServerContext['logger'];
  /** Часы приложения; нет — системные. */
  readonly clock?: Clock;
  /** Каталог данных учебного мира (задачи, лог операций). */
  readonly dataDir: string;
  /** uuid пользователей учебного мира. */
  readonly users: readonly string[];
  /** id Telegram пользователей по порядку `users`; лишних пользователей бот не слышит. */
  readonly telegramIds: readonly number[];
};
