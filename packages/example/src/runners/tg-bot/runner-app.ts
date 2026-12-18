import { ExampleApp } from 'dmg-core/testing/example';
import { MemoryConversationStore, MemoryLinkStore } from 'dmg-ui/chat-ui';
import type { ServerContext } from 'dmg-ui/server';
import type { RunnerAppSpec } from './runner-app.types';
import { TelegramPeople } from './telegram-people';

/**
 * Сборка примера (D-UI-68, D-UI-209): учебное приложение, хранилища бесед и
 * ссылок на экран в памяти (D-UI-127), личность Telegram ↔ uuid. Данные
 * живут здесь, а не в узле: узел над той же сборкой продолжает беседы.
 */
export class RunnerApp {
  readonly example: ExampleApp;
  readonly store = new MemoryConversationStore();
  readonly links = new MemoryLinkStore();
  readonly people: TelegramPeople;
  readonly bus: ServerContext['bus'];
  readonly logger: ServerContext['logger'];

  constructor(spec: RunnerAppSpec) {
    const { bus, logger } = spec;
    this.bus = bus;
    this.logger = logger;
    this.people = new TelegramPeople(spec.telegramIds, spec.users);
    this.example = new ExampleApp(
      { mode: 'test', dataDir: spec.dataDir, users: spec.users },
      {
        bus,
        logger,
        ...(spec.clock !== undefined ? { clock: spec.clock } : {}),
      },
    );
  }
}
