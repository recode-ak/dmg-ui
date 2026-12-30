import { TempDir, testUuid } from 'dmg-core/testing';
import { TelegramWorld } from 'dmg-ui/tg-bot/testing';
import { RunnerApp } from './runner-app';
import { RunnerBot } from './runner-bot';

/**
 * Люди учебного мира (D-UI-209): id Telegram — их личные чаты, uuid —
 * `testUuid(key)`; `role` — подпись персоны в `/persona` dev-режима.
 */
export const RUNNER_PERSONS = {
  anna: {
    telegram: 7350001234,
    name: 'Анна',
    role: 'ставит и поручает задачи',
  },
  boris: {
    telegram: 7350005678,
    name: 'Борис',
    role: 'получает поручения',
  },
};

/**
 * Учебный бот в мире: id — как у бота в апдейтах `TestUpdates`
 * (`my_chat_member`), имя (`getMe`) — из него ссылки `t.me/<имя>?start=<код>`.
 */
export const RUNNER_BOT = { id: 7350007777, username: 'example_bot' };

/**
 * Мир учебного бота (D-UI-209, D-UI-210) над новым временным каталогом:
 * сборка `RunnerApp` на портах мира ядра, узел `RunnerBot` на подставном
 * Telegram с наблюдателем и счётчиками мира, запуск и остановка заданий
 * учебного домена, колбэк часов — наступившие из них, уборка — каталог. `offline` — uuid пользователей
 * домена без Telegram (бот их не слышит, уведомление им не доходит). Общий
 * для сквозного теста и скрипта предпрогона.
 */
export const runnerWorld = async (offline: readonly string[] = []) => {
  const dir = TempDir.create('runner-bot-');
  const keys = Object.keys(RUNNER_PERSONS) as (keyof typeof RUNNER_PERSONS)[];
  const world = await TelegramWorld.create({
    // Учебное приложение берёт людей при сборке: uuid — тот же `testUuid(key)`, что у мира.
    app: (ports) =>
      new RunnerApp({
        ...ports,
        dataDir: dir.path,
        users: [...keys.map((key) => testUuid(key)), ...offline],
        telegramIds: keys.map((key) => RUNNER_PERSONS[key].telegram),
      }),
    bot: (app, { telegram, observer, ids }) =>
      new RunnerBot({
        app,
        api: telegram,
        bot: RUNNER_BOT.id,
        username: RUNNER_BOT.username,
        observer,
        ids,
      }),
    persons: RUNNER_PERSONS,
    start: (app) => {
      app.jobs.start();
      return () => app.jobs.stop();
    },
    onClock: (app) => app.jobs.runDueJobs(),
    cleanup: () => dir.dispose(),
  });
  return { world, dir };
};
