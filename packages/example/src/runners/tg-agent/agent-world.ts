import type { AgentLimits, AgentModel } from 'dmg-core/agent/app';
import { TempDir, testUuid } from 'dmg-core/testing';
import type { ChatEntryPointSpec } from 'dmg-ui/chat-ui';
import { TELEGRAM_VIA } from 'dmg-ui/tg-bot';
import { TelegramWorld } from 'dmg-ui/tg-bot/testing';
import { RunnerBot } from '../tg-bot/runner-bot';
import { ENTRY_POINTS } from '../tg-bot/runner-bot.const';
import { RUNNER_BOT, RUNNER_PERSONS } from '../tg-bot/runner-world';
import { AgentApp } from './agent-app';
import { ExampleAgentUiAppDef } from './example-agent.ui-app';
import { exampleAgentCodes, exampleAgentViews } from './example-agent-views';

/** Точки входа учебного бота и команда `/agent`. */
export const AGENT_ENTRY_POINTS = [
  ...ENTRY_POINTS,
  { entry: 'agent', via: TELEGRAM_VIA.menu, key: 'agent' },
] as const satisfies readonly ChatEntryPointSpec[];

/**
 * Мир учебного бота с агентом, как `runnerWorld`: модель подаёт тест,
 * `outsiders` — люди, которых бот знает, а приложение нет, `limits` —
 * пределы расхода вместо своих у приложения, `timeZone` — пояс людей.
 */
export const agentWorld = async (
  model: AgentModel,
  outsiders: readonly (keyof typeof RUNNER_PERSONS)[] = [],
  limits?: AgentLimits,
  timeZone?: string,
) => {
  const dir = TempDir.create('agent-bot-');
  const keys = Object.keys(RUNNER_PERSONS) as (keyof typeof RUNNER_PERSONS)[];
  const world = await TelegramWorld.create({
    app: (ports) =>
      new AgentApp({
        ...ports,
        model,
        ...(limits === undefined ? {} : { limits }),
        dataDir: dir.path,
        users: keys.map((key) => testUuid(key)),
        outsiders: outsiders.map((key) => testUuid(key)),
        telegramIds: keys.map((key) => RUNNER_PERSONS[key].telegram),
      }),
    start: (app) => app.start(),
    bot: (app, { telegram, observer, ids }) =>
      new RunnerBot({
        app,
        api: telegram,
        bot: RUNNER_BOT.id,
        username: RUNNER_BOT.username,
        observer,
        ids,
        ...(timeZone === undefined ? {} : { timeZone }),
        ui: {
          app: ExampleAgentUiAppDef,
          codes: exampleAgentCodes(),
          views: exampleAgentViews(),
          entryPoints: AGENT_ENTRY_POINTS,
        },
      }),
    persons: RUNNER_PERSONS,
    cleanup: () => dir.dispose(),
  });
  return { world, dir };
};
