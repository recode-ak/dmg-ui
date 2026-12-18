import type { UiObserver } from 'dmg-ui';
import type { BotApi } from 'dmg-ui/tg-bot';
import type { RunnerApp } from './runner-app';

/** Счётчики беседы вместо случайных: id запросов следа и эпохи ссылок. */
export type RunnerBotIds = {
  readonly requestIds: () => string;
  readonly epochs: () => string;
};

/**
 * Узел примера (D-UI-68): сборка, порт Bot API, id и имя бота; наблюдатель
 * и счётчики подаёт мир тестов (D-UI-209).
 */
export type RunnerBotSpec = {
  readonly app: RunnerApp;
  readonly api: BotApi;
  /** id самого бота (`getMe`). */
  readonly bot: number;
  /** Имя бота (`getMe`): из него — ссылки на экран `t.me/<имя>?start=<код>` (D-UI-127). */
  readonly username: string;
  /** Наблюдатель уведомлений и бесед; нет — дефекты бесед только в журнал. */
  readonly observer?: UiObserver;
  /** Счётчики беседы; нет — случайные. */
  readonly ids?: RunnerBotIds;
};
