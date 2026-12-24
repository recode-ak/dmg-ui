import type { AgentLimits, AgentModel } from 'dmg-core/agent/app';
import { type Clock, systemClock } from 'dmg-core/app';
import { AgentExampleApp } from 'dmg-core/testing/example-agent';
import { MemoryConversationStore, MemoryLinkStore } from 'dmg-ui/chat-ui';
import type { ServerContext } from 'dmg-ui/server';
import type { RunnerAppSpec } from '../tg-bot/runner-app.types';
import { TelegramPeople } from '../tg-bot/telegram-people';

/**
 * Сборка примера с агентом: порты `RunnerApp`, модель агента, `outsiders` —
 * uuid людей, которых бот знает, а приложение нет, и пределы расхода (без
 * них — свои у приложения).
 */
export type AgentAppSpec = RunnerAppSpec & {
  readonly model: AgentModel;
  readonly outsiders?: readonly string[];
  readonly limits?: AgentLimits;
};

/**
 * Сборка бота с агентом: учебное приложение с агентом, хранилища бесед и
 * ссылок в памяти, личность Telegram ↔ uuid.
 */
export class AgentApp {
  readonly example: AgentExampleApp;
  readonly store = new MemoryConversationStore();
  readonly links = new MemoryLinkStore();
  readonly people: TelegramPeople;
  readonly bus: ServerContext['bus'];
  readonly logger: ServerContext['logger'];
  readonly clock: Clock;

  constructor(spec: AgentAppSpec) {
    const { bus, logger, users, outsiders = [], limits } = spec;
    this.bus = bus;
    this.logger = logger;
    this.clock = spec.clock ?? systemClock;
    this.people = new TelegramPeople(spec.telegramIds, users);
    this.example = new AgentExampleApp(
      {
        mode: 'test',
        dataDir: spec.dataDir,
        users: users.filter((uuid) => !outsiders.includes(uuid)),
      },
      {
        bus,
        logger,
        clock: this.clock,
        model: spec.model,
        ...(limits === undefined ? {} : { limits }),
      },
    );
  }

  /** Подписывает реакции приложения; возвращает остановку. */
  start(): () => void {
    return this.example.start();
  }
}
