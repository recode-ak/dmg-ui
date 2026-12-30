import { type Clock, InProcJobScheduler, systemClock } from 'dmg-core/app';
import { ExampleApp, ExampleAppDef } from 'dmg-core/testing/example';
import { MemoryConversationStore, MemoryLinkStore } from 'dmg-ui/chat-ui';
import type { ServerContext } from 'dmg-ui/server';
import type { RunnerAppSpec } from './runner-app.types';
import { TelegramPeople } from './telegram-people';

/**
 * Сборка примера (D-UI-68, D-UI-127, D-UI-209): учебное приложение,
 * хранилища бесед и ссылок на экран в памяти, личность Telegram ↔ uuid,
 * планировщик заданий учебного домена (запускает и останавливает хозяин).
 * Данные живут здесь, а не в узле: узел над той же сборкой продолжает беседы.
 */
export class RunnerApp {
  readonly example: ExampleApp;
  readonly store = new MemoryConversationStore();
  readonly links = new MemoryLinkStore();
  readonly people: TelegramPeople;
  readonly bus: ServerContext['bus'];
  readonly logger: ServerContext['logger'];
  /** Часы приложения: мира в тесте, системные у живого бота. */
  readonly clock: Clock;
  /**
   * Задания учебного домена по расписанию на часах сборки; после сдвига часов
   * наступившие прогоняет `jobs.runDueJobs()` (D-187 ядра).
   */
  readonly jobs: InProcJobScheduler;

  constructor(spec: RunnerAppSpec) {
    const { bus, logger } = spec;
    this.bus = bus;
    this.logger = logger;
    this.clock = spec.clock ?? systemClock;
    this.people = new TelegramPeople(spec.telegramIds, spec.users);
    this.example = new ExampleApp(
      { mode: 'test', dataDir: spec.dataDir, users: spec.users },
      {
        bus,
        logger,
        clock: this.clock,
      },
    );
    this.jobs = new InProcJobScheduler({
      api: this.example.api,
      modules: ExampleAppDef.modules,
      clock: this.clock,
      logger,
    });
  }
}
