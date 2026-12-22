import { type Timestamp, Trace } from 'dmg-core';
import { type Clock, JobSchedulePlanner, systemClock } from 'dmg-core/app';
import { ExampleApp, ExampleAppDef } from 'dmg-core/testing/example';
import { MemoryConversationStore, MemoryLinkStore } from 'dmg-ui/chat-ui';
import type { ServerContext } from 'dmg-ui/server';
import type { RunnerAppSpec } from './runner-app.types';
import { TelegramPeople } from './telegram-people';

/**
 * Сборка примера (D-UI-68, D-UI-127, D-UI-209): учебное приложение,
 * хранилища бесед и ссылок на экран в памяти, личность Telegram ↔ uuid.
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
  }

  /**
   * Колбэк сдвига часов (D-UI-210): каждое задание учебного домена, у
   * которого по расписанию был срок после `before` и не позже часов
   * сборки, — один прогон, как догон планировщика ядра (D-71 ядра).
   * Задания ядра идут на таймерах, мир их не ждёт: шаг часов зовёт это сам.
   * Отказ прогона — исключение с именем задания и кодом.
   */
  async runDueJobs(before: Timestamp): Promise<void> {
    const now = this.clock();
    const planner = new JobSchedulePlanner();
    for (const module of ExampleAppDef.modules) {
      for (const job of module.jobs) {
        if (planner.nextRunAfter(job.schedule, before) > now) continue;
        const result = await this.example.api.runJob(
          module,
          job,
          Trace.forJob(job),
        );
        if (!result.ok) {
          throw new Error(
            `RunnerApp: задание ${job.name} — ${result.error.code}`,
          );
        }
      }
    }
  }
}
