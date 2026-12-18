import type { Logger } from 'dmg-core/app';
import type { BotApi } from 'dmg-ui/tg-bot';
import { DevClock, DevPersonas } from 'dmg-ui/tg-bot/dev';
import { CALL_PERSONS, CallApp, CallBot } from './recipe-bot';

// Раннер бота продукта из рецепта (docs/guides/bot-recipe.md): над портом
// Bot API — боевой узел или dev-режим, если задан dev-аккаунт. Транспорт
// (опрос с токеном тестового бота, адаптер порта) — у продукта, здесь его нет.

/** Окружение раннера: `CALL_BOT_DEV` — id dev-аккаунта, `NODE_ENV`. */
type CallEnv = Readonly<Record<string, string | undefined>>;

/** Что раннер отдаёт опросу: запуск и приём апдейта. */
export type CallRunner = Pick<CallBot, 'start' | 'receive'>;

/** id dev-аккаунта или `undefined`; с `NODE_ENV=production` — отказ: dev-режим только у тестового бота. */
export const devAccount = (env: CallEnv): number | undefined => {
  const raw = env.CALL_BOT_DEV;
  if (raw === undefined || raw === '') return undefined;
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'CALL_BOT_DEV при NODE_ENV=production: dev-режим — только тестовый бот',
    );
  }
  return Number(raw);
};

/**
 * Узел над портом `api`; dev-аккаунт задан — dev-режим: часы `DevClock` в
 * сборке, персоны мира, порт с перенаправлением, приём через `DevPersonas`.
 */
export const callRunner = (
  env: CallEnv,
  api: BotApi,
  logger: Logger,
): CallRunner => {
  const dev = devAccount(env);
  if (dev === undefined) return new CallBot(new CallApp(Date.now), api);
  const clock = new DevClock({
    zone: 'Asia/Oral',
    logger,
    onShift: () => app.runDue(),
  });
  const app = new CallApp(clock.clock);
  const personas = new DevPersonas({
    dev,
    persons: CALL_PERSONS,
    logger,
    clock,
  });
  const port = personas.wrap(api);
  const bot = new CallBot(app, port);
  return {
    start: () => bot.start(),
    receive: async (update) => {
      const inbound = await personas.receive(update);
      if (inbound.kind === 'update') await bot.receive(inbound.update);
      if (inbound.kind === 'reply') await port.sendMessage(inbound.reply);
    },
  };
};
