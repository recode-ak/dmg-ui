import type { Timestamp } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import type { ServerContext } from 'dmg-ui/server';
import type { BotApi } from 'dmg-ui/tg-bot';
import { DevClock, DevPersonas } from 'dmg-ui/tg-bot/dev';
import { RunnerApp } from './runner-app';
import type { RunnerBot } from './runner-bot';
import { EXAMPLE_TIME_ZONE } from './runner-bot.const';
import type { RunnerDevAssembly, RunnerDevSpec } from './runner-dev.types';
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

  /** Порт узла: исходящие персонам — в dev-чат с пометкой адресата. */
  wrap(api: BotApi): BotApi {
    return this.personas.wrap(api);
  }

  /**
   * Приёмник опроса: ответ dev-команды — в dev-чат порта `api`, апдейт —
   * узлу. Сбой отправки ответа — `error` без данных; приём не бросает.
   */
  target(
    node: Pick<RunnerBot, 'receive'>,
    api: BotApi,
  ): Pick<RunnerBot, 'receive'> {
    return {
      receive: async (update) => {
        const inbound = await this.personas.receive(update);
        if (inbound.kind === 'update') return node.receive(inbound.update);
        await api.sendMessage(inbound.reply).catch(() => {
          this.logger.error('RunnerDev', 'ответ dev-команды не отправлен');
        });
      },
    };
  }
}
