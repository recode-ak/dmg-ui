import type { Timestamp } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import type { ServerContext } from 'dmg-ui/server';
import type { BotApi } from 'dmg-ui/tg-bot';
import { DevClock, DevPersonas } from 'dmg-ui/tg-bot/dev';
import { RunnerApp } from './runner-app';
import type { RunnerBot } from './runner-bot';
import { EXAMPLE_TIME_ZONE } from './runner-bot.const';
import type {
  RunnerDevAssembly,
  RunnerDevConnection,
  RunnerDevSpec,
} from './runner-dev.types';
import { RUNNER_PERSONS } from './runner-world';

/**
 * Dev-режим учебного раннера (D-UI-213): люди бота — персоны мира тестов, их
 * играет dev-аккаунт; часы сборки — `DevClock` в зоне примера, сдвиг
 * прогоняет наступившие задания (`RunnerApp.runDueJobs`). Включает `main.ts`
 * при `EXAMPLE_TG_DEV`; при `NODE_ENV=production` раннер не стартует.
 */
export class RunnerDev {
  private constructor(
    private readonly personas: DevPersonas,
    private readonly logger: ServerContext['logger'],
  ) {}

  /** Сборка `RunnerApp` с людьми мира и часами dev-режима и dev-режим над ней. */
  static assemble(spec: RunnerDevSpec): RunnerDevAssembly {
    const { dev, logger, now } = spec;
    // Колбэк сдвига зовёт сборку, а сборке нужны часы — часы раньше сборки.
    const due: { run: (before: Timestamp) => Promise<void> } = {
      run: async () => {},
    };
    const clock = new DevClock({
      zone: EXAMPLE_TIME_ZONE,
      logger,
      onShift: (before) => due.run(before),
      ...(now !== undefined ? { now } : {}),
    });
    const keys = Object.keys(RUNNER_PERSONS) as (keyof typeof RUNNER_PERSONS)[];
    const app = new RunnerApp({
      bus: spec.bus,
      logger,
      dataDir: spec.dataDir,
      clock: clock.clock,
      // Люди — те же, что у мира тестов: uuid — `testUuid(key)`.
      users: keys.map((key) => testUuid(key)),
      telegramIds: keys.map((key) => RUNNER_PERSONS[key].telegram),
    });
    due.run = (before) => app.runDueJobs(before);
    const personas = new DevPersonas({
      dev,
      persons: RUNNER_PERSONS,
      logger,
      clock,
    });
    return { app, dev: new RunnerDev(personas, logger) };
  }

  /**
   * Узел dev-режима над портом `api`: узлу — порт с перенаправлением исходящих
   * персонам в dev-чат, опросу — приёмник: ответ dev-команды — в dev-чат,
   * апдейт — узлу, отказ — никуда. Сбой отправки ответа — `error` без данных.
   * Апдейты разбираются по одному в порядке прихода, узел начинает их в том же
   * порядке; его завершения следующий не ждёт (опрос подаёт без ожидания).
   */
  connect<N extends Pick<RunnerBot, 'receive'>>(
    api: BotApi,
    node: (api: BotApi) => N,
  ): RunnerDevConnection<N> {
    const port = this.personas.wrap(api);
    const bot = node(port);
    let parsed: Promise<unknown> = Promise.resolve();
    const receive = (update: unknown): Promise<void> => {
      // Обёртка `done` не даёт очереди разбора ждать узел.
      const started = parsed.then(async () => {
        const inbound = await this.personas.receive(update);
        if (inbound.kind === 'update') {
          return { done: bot.receive(inbound.update) };
        }
        if (inbound.kind === 'ignored') return { done: Promise.resolve() };
        const sent = port.sendMessage(inbound.reply).then(
          () => {},
          () => {
            this.logger.error('RunnerDev', 'ответ dev-команды не отправлен');
          },
        );
        return { done: sent };
      });
      parsed = started.catch(() => {});
      return started.then(({ done }) => done);
    };
    return { node: bot, target: { receive } };
  }
}
