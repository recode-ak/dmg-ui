import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConsoleLogger, InProcEventBus } from 'dmg-core/app';
import type { BotApi } from 'dmg-ui/tg-bot';
import { GrammyPolling } from './grammy-polling';
import { RunnerApp } from './runner-app';
import { RunnerBot } from './runner-bot';
import {
  ENTRY_POINTS,
  EXAMPLE_USER_A,
  EXAMPLE_USER_B,
} from './runner-bot.const';
import { RunnerDev } from './runner-dev';
import { RunnerEnv } from './runner-env';
import { RUNNER_PERSONS } from './runner-world';
import { TracingBotApi } from './tracing-bot-api';

// Вход примера (D-UI-68): единственный читатель окружения (ARC-09). Отказ
// окружения печатает имя переменной без значений и завершает процесс.
// Ни токена, ни id людей в консоль не идёт. С `EXAMPLE_TG_DEV` — dev-режим
// (D-UI-213): люди бота — персоны мира, часы — со сдвигом `/clock`; при
// `NODE_ENV=production` окружение не годится, процесс не стартует.

const env = RunnerEnv.read(process.env);
if (!env.ok) {
  console.error(`Окружение не годится: ${env.error.text}`);
  process.exit(1);
}
const { token, users, logLevel, tracePath, dataDir, dev } = env.value;

const logger = new ConsoleLogger({ level: logLevel });
const { polling, api: botApi } = GrammyPolling.connect(token, logger);
const api = new TracingBotApi({
  api: botApi,
  ...(tracePath !== undefined ? { path: tracePath } : {}),
  logger,
});

const me = await polling.identify().catch(() => {
  console.error('Не удалось получить данные бота: проверьте токен и сеть.');
  process.exit(1);
});
const ports = {
  bus: new InProcEventBus(logger),
  logger,
  dataDir: dataDir ?? (await mkdtemp(join(tmpdir(), 'example-tg-'))),
};
const devMode =
  dev === undefined ? undefined : RunnerDev.assemble({ ...ports, dev });
const app =
  devMode?.app ??
  new RunnerApp({
    ...ports,
    users: [EXAMPLE_USER_A, EXAMPLE_USER_B],
    telegramIds: users,
  });
const node = (port: BotApi) =>
  new RunnerBot({ app, api: port, bot: me.id, username: me.username });
// Трасса — под перенаправлением: в ней то, что ушло в Telegram на самом деле.
const connected = devMode?.dev.connect(api, node);
const example = connected?.node ?? node(api);

let stopping = false;
const shutdown = async (): Promise<void> => {
  if (stopping) return;
  stopping = true;
  await polling.stop();
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await example.start();
// Задания — только в dev-режиме: там часы сдвигают и наступившие прогоняют.
if (devMode !== undefined) app.jobs.start();
// Опрос уже кончился: сначала задания, потом уведомления и беседы. Реакций
// учебного приложения раннер не подписывает; подписал бы — `await off()` из
// `ApiApp.subscribe()` шёл бы между ними.
const close = async (): Promise<void> => {
  await app.jobs.stop();
  await example.close();
};
const commands = ENTRY_POINTS.filter((point) => point.via === 'menu').length;
const personas = Object.entries(RUNNER_PERSONS)
  .map(([key, { role }]) => `${key} (${role})`)
  .join(', ');
console.log(
  devMode === undefined
    ? `Готов: @${me.username}. Пользователь B для «Назначить»: ${EXAMPLE_USER_B}. Команд меню: ${commands}.`
    : `Готов: @${me.username}, dev-режим. Персоны (/persona <номер или ключ>): ${personas}; часы — /clock. Команд меню: ${commands}.`,
);

// Сигнал пришёл, пока бот запускался: опрос не начинаем — иначе его уже нечем
// остановить, кроме `SIGKILL`.
if (!stopping) {
  try {
    await polling.start(connected?.target ?? example);
  } catch (error) {
    if (GrammyPolling.isConflict(error)) {
      console.error(
        'Конфликт getUpdates (409): на этом токене уже работает другой исполнитель. Остановите его и запустите пример снова.',
      );
    } else {
      console.error('Опрос остановлен из-за ошибки Bot API.');
    }
    await close();
    process.exit(1);
  }
}
await close();
