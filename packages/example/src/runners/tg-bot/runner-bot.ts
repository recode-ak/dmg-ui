import type { ExampleUser } from 'dmg-core/testing/example';
import type { UiObserver } from 'dmg-ui';
import { Conversations } from 'dmg-ui/chat-ui';
import {
  ApiAppDispatch,
  LoggedUiObserver,
  type PersonPlaces,
  UiNotifier,
  UiServer,
} from 'dmg-ui/server';
import {
  TelegramEntryTable,
  TelegramLinks,
  TelegramMenu,
  TelegramMessenger,
  TelegramUpdates,
} from 'dmg-ui/tg-bot';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';
import { exampleCodes } from '../example-codes';
import { exampleTelegramViews } from './example-telegram-views';
import { ENTRY_POINTS, EXAMPLE_TIME_ZONE } from './runner-bot.const';
import type { RunnerBotSpec, RunnerBotUi } from './runner-bot.types';

/** Место людей примера: один пояс на всех. */
const placesIn = (timeZone: string): PersonPlaces => ({
  place: async () => ({ locale: 'ru-RU', timeZone }),
});

/**
 * Узел примера (D-UI-68): беседы, приём апдейтов, меню и уведомления на порту
 * Bot API над сборкой — её приложением, хранилищами и людьми; приложение UI
 * — параметром `ui`.
 * Не знает ни сети, ни библиотеки: порт приходит параметром. Новый узел над
 * той же сборкой продолжает беседы. Образец сборки — сторис Telegram пакета.
 */
export class RunnerBot {
  private readonly conversations: Conversations<ExampleUser>;
  private readonly telegram: TelegramUpdates;
  private readonly menu: TelegramMenu;
  private readonly notifier: UiNotifier<ExampleUser>;
  private readonly logger: RunnerBotSpec['app']['logger'];
  private stopNotifier: (() => void) | undefined;

  constructor(spec: RunnerBotSpec) {
    const { api, app } = spec;
    const { logger, bus, people, example } = app;
    this.logger = logger;
    const context = { bus, logger };
    const dispatch = new ApiAppDispatch(example.api);
    const ui = spec.ui ?? RunnerBot.dialogUi();
    const { codes, entryPoints } = ui;
    const places = placesIn(spec.timeZone ?? EXAMPLE_TIME_ZONE);
    const server = new UiServer({ set: ui.app.set, dispatch, context });
    // Дефект кода экрана и действия уведомления — в лог (D-UI-171) и
    // наблюдателю узла, если он подан.
    const logged = new LoggedUiObserver(logger);
    const watcher = spec.observer;
    const observer: UiObserver =
      watcher === undefined
        ? logged
        : {
            record: (entry) => {
              logged.record(entry);
              watcher.record(entry);
            },
          };
    const messenger = new TelegramMessenger({ api, logger });
    this.conversations = new Conversations({
      app: ui.app,
      codes,
      server,
      views: ui.views,
      observer,
      messenger,
      store: app.store,
      logger,
      people: async (sender) => people.uuidOf(sender),
      peers: async (uuid) => people.idOf(uuid),
      callers: example.callers,
      places,
      links: {
        store: app.links,
        url: TelegramLinks.url(spec.username),
      },
      // Команда входа для справки о беседе — из таблицы точек входа.
      start: new TelegramEntryTable(entryPoints).start(),
      ...spec.ids,
    });
    this.telegram = new TelegramUpdates({
      conversations: this.conversations,
      messenger,
      logger,
      entryPoints,
      bot: spec.bot,
    });
    this.menu = new TelegramMenu({
      api,
      logger,
      app: ui.app,
      entryPoints,
    });
    this.notifier = new UiNotifier({
      app: ui.app,
      codes,
      dispatch,
      people: places,
      callers: example.callers,
      delivery: this.conversations,
      // Дефект кода уведомления UiNotifier пишет в лог сам; записи — наблюдателю узла, если он подан.
      observer: watcher ?? { record: () => {} },
      context,
    });
  }

  private static dialogUi(): RunnerBotUi {
    return {
      app: ExampleDialogUiAppDef,
      codes: exampleCodes({}, ExampleDialogUiAppDef),
      views: exampleTelegramViews(ExampleDialogUiAppDef),
      entryPoints: ENTRY_POINTS,
    };
  }

  /** Подписывает уведомления и публикует меню команд; повторный вызов ничего не делает. */
  async start(): Promise<void> {
    if (this.stopNotifier !== undefined) return;
    this.stopNotifier = this.notifier.start();
    await this.menu.publish();
  }

  /** Один апдейт Telegram; не бросает (ERR-01): сбой — запись без данных. */
  async receive(update: unknown): Promise<void> {
    try {
      await this.telegram.receive(update);
    } catch (error) {
      this.logger.error('RunnerBot', 'сбой приёма апдейта', {
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  /** Разрешается, когда беседы обработали всё принятое. */
  async settled(): Promise<void> {
    await this.conversations.settled();
  }

  /** Отписывает уведомления и закрывает беседы; безопасно без `start` и повторно. */
  async close(): Promise<void> {
    this.stopNotifier?.();
    this.stopNotifier = undefined;
    await this.conversations.close();
  }
}
