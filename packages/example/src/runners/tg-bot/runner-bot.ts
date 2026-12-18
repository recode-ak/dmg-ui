import type { ExampleUser } from 'dmg-core/testing/example';
import { ExampleApp } from 'dmg-core/testing/example';
import {
  Conversations,
  MemoryConversationStore,
  MemoryLinkStore,
} from 'dmg-ui/chat-ui';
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
import { ExampleUiSetDef } from '../../platform/ui';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';
import { exampleCodes } from '../example-codes';
import { exampleTelegramViews } from './example-telegram-views';
import {
  ENTRY_POINTS,
  EXAMPLE_USER_A,
  EXAMPLE_USER_B,
} from './runner-bot.const';
import type { RunnerBotSpec } from './runner-bot.types';
import { TelegramPeople } from './telegram-people';

/** Место людей примера: часовой пояс момента из карточки задачи (`Asia/Oral`). */
const PLACES: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/**
 * Узел примера (D-UI-68): учебное приложение, беседы и ссылки на экран в
 * памяти (D-UI-127), приём апдейтов, меню и уведомления на порту Bot API.
 * Не знает ни сети, ни библиотеки: порт приходит параметром. Образец сборки —
 * сторис Telegram пакета.
 */
export class RunnerBot {
  private readonly conversations: Conversations<ExampleUser>;
  private readonly telegram: TelegramUpdates;
  private readonly menu: TelegramMenu;
  private readonly notifier: UiNotifier<ExampleUser>;
  private readonly logger: RunnerBotSpec['logger'];
  private stopNotifier: (() => void) | undefined;

  constructor(spec: RunnerBotSpec) {
    const { api, logger, bus } = spec;
    this.logger = logger;
    const context = { bus, logger };
    const people = new TelegramPeople(spec.users, [
      EXAMPLE_USER_A,
      EXAMPLE_USER_B,
    ]);
    const example = new ExampleApp(
      {
        mode: 'test',
        dataDir: spec.dataDir,
        users: [EXAMPLE_USER_A, EXAMPLE_USER_B],
      },
      { bus, logger },
    );
    const dispatch = new ApiAppDispatch(example.api);
    const server = new UiServer({ set: ExampleUiSetDef, dispatch, context });
    const codes = exampleCodes({}, ExampleDialogUiAppDef);
    // Дефект кода экрана и действия уведомления — в лог (D-UI-171).
    const observer = new LoggedUiObserver(logger);
    const messenger = new TelegramMessenger({ api, logger });
    this.conversations = new Conversations({
      app: ExampleDialogUiAppDef,
      codes,
      server,
      views: exampleTelegramViews(ExampleDialogUiAppDef),
      observer,
      messenger,
      store: new MemoryConversationStore(),
      logger,
      people: async (sender) => people.uuidOf(sender),
      peers: async (uuid) => people.idOf(uuid),
      callers: example.callers,
      places: PLACES,
      links: {
        store: new MemoryLinkStore(),
        url: TelegramLinks.url(spec.username),
      },
      // Команда входа для справки о беседе — из таблицы точек входа.
      start: new TelegramEntryTable(ENTRY_POINTS).start(),
    });
    this.telegram = new TelegramUpdates({
      conversations: this.conversations,
      messenger,
      logger,
      entryPoints: ENTRY_POINTS,
      bot: spec.bot,
    });
    this.menu = new TelegramMenu({
      api,
      logger,
      app: ExampleDialogUiAppDef,
      entryPoints: ENTRY_POINTS,
    });
    this.notifier = new UiNotifier({
      app: ExampleDialogUiAppDef,
      codes,
      dispatch,
      people: PLACES,
      callers: example.callers,
      delivery: this.conversations,
      // Дефект кода уведомления UiNotifier пишет в лог сам; журнал операций примеру не нужен.
      observer: { record: () => {} },
      context,
    });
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
