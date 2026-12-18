import type { BotApi } from 'dmg-ui/tg-bot';
import type { RunnerApp } from './runner-app';

/** Узел примера (D-UI-68): сборка, порт Bot API, id и имя бота. */
export type RunnerBotSpec = {
  readonly app: RunnerApp;
  readonly api: BotApi;
  /** id самого бота (`getMe`). */
  readonly bot: number;
  /** Имя бота (`getMe`): из него — ссылки на экран `t.me/<имя>?start=<код>` (D-UI-127). */
  readonly username: string;
};
