import type { AnyUiAppDef, AppCodeLoaders, UiObserver } from 'dmg-ui';
import type { AppChatViews, ChatEntryPointSpec } from 'dmg-ui/chat-ui';
import type { BotApi } from 'dmg-ui/tg-bot';
import type { RunnerApp } from './runner-app';

/** Счётчики беседы вместо случайных: id запросов следа и эпохи ссылок. */
export type RunnerBotIds = {
  readonly requestIds: () => string;
  readonly epochs: () => string;
};

/**
 * Приложение UI узла: реестры кода и представлений и точки входа — всё от
 * одного `app`.
 */
export type RunnerBotUi = {
  readonly app: AnyUiAppDef;
  readonly codes: AppCodeLoaders;
  readonly views: AppChatViews;
  readonly entryPoints: readonly ChatEntryPointSpec[];
};

/**
 * Узел примера (D-UI-68, D-UI-209): сборка, порт Bot API, id и имя бота;
 * наблюдатель и счётчики подаёт мир тестов.
 */
export type RunnerBotSpec = {
  /** Нет — учебное приложение в диалоге. */
  readonly ui?: RunnerBotUi;
  /** Сборка: учебная `RunnerApp` или другая с тем же, что берёт узел. */
  readonly app: Pick<
    RunnerApp,
    'store' | 'links' | 'people' | 'bus' | 'logger'
  > & { readonly example: Pick<RunnerApp['example'], 'api' | 'callers'> };
  readonly api: BotApi;
  /** id самого бота (`getMe`). */
  readonly bot: number;
  /** Имя бота (`getMe`, D-UI-127): из него — ссылки на экран `t.me/<имя>?start=<код>`. */
  readonly username: string;
  /** Пояс людей; нет — пояс момента из карточки задачи. */
  readonly timeZone?: string;
  /** Наблюдатель уведомлений и бесед; нет — дефекты бесед только в журнал. */
  readonly observer?: UiObserver;
  /** Счётчики беседы; нет — случайные. */
  readonly ids?: RunnerBotIds;
};
