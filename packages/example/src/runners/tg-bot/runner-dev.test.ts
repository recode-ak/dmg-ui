import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { AwaitingBus, MemoryLogger, TempDir } from 'dmg-core/testing';
import {
  type BotChatLine,
  MemoryBotApi,
  TelegramWorld,
  TestUpdates,
} from 'dmg-ui/tg-bot/testing';
import { RunnerBot } from './runner-bot';
import { RunnerDev } from './runner-dev';
import type { RunnerDevAssembly } from './runner-dev.types';
import { RUNNER_BOT, RUNNER_PERSONS } from './runner-world';

// Dev-режим учебного раннера (D-UI-213) на мире пакета: сборка и проводка
// dev-режима — те же, что у `main.ts`, над портами мира (часы без сдвига — часы мира);
// dev-аккаунт играет персон мира, сдвиг часов прогоняет наступившие задания.

const DEV = 7350009999;

let world: TelegramWorld<RunnerDevAssembly>;
let logger: MemoryLogger;
let dir: TempDir;

beforeEach(async () => {
  dir = TempDir.create('runner-dev-');
  world = await TelegramWorld.create({
    app: (ports) => {
      logger = ports.logger;
      return RunnerDev.assemble({
        ...ports,
        dev: DEV,
        now: ports.clock,
        dataDir: dir.path,
      });
    },
    start: ({ app }) => {
      app.jobs.start();
      return () => app.jobs.stop();
    },
    bot: ({ app, dev }, { telegram, observer, ids }) => {
      const { node, target } = dev.connect(
        telegram,
        (api) =>
          new RunnerBot({
            app,
            api,
            bot: RUNNER_BOT.id,
            username: RUNNER_BOT.username,
            observer,
            ids,
          }),
      );
      return {
        start: () => node.start(),
        receive: (update) => target.receive(update),
        settled: () => node.settled(),
        close: () => node.close(),
      };
    },
    cleanup: () => dir.dispose(),
  });
});

afterEach(() => world.cleanup());

const say = (text: string) => world.receive(world.updates.text(DEV, text));
const devChat = () => world.telegram.chat(DEV);
const labels = (line: BotChatLine | undefined) =>
  (line?.keyboard ?? []).flat().map((button) => button.text);

describe('RunnerDev — персоны и часы учебного бота', () => {
  test('/persona anna, /start — ответ команды и список Анны в dev-чате с пометкой', async () => {
    await say('/persona anna');
    await say('/start');

    const [reply, list] = devChat();
    expect(reply?.text).toBe('Дальше ты — Анна (anna).');
    expect(list?.text).toStartWith('→ Анна\n');
    expect(labels(list)).toContain('Создать задачу');
  });

  test('/persona — список с номерами и ролями персон', async () => {
    await say('/persona');

    expect(devChat().at(-1)?.text).toBe(
      [
        'Персоны: /persona <номер или ключ>',
        '',
        '1. anna — Анна (ставит и поручает задачи)',
        '2. boris — Борис (получает поручения)',
      ].join('\n'),
    );
  });

  test('/clock +3h — сдвиг прогоняет наступившие задания учебного домена: выполненная задача ушла из списка', async () => {
    await say('/persona anna');
    await say('/start');
    await say('Хлеб');
    const place = devChat().findLast((line) =>
      labels(line).includes('✅ Выполнить'),
    );
    const done = place?.keyboard
      .flat()
      .find((button) => button.text === '✅ Выполнить');
    if (
      place === undefined ||
      done === undefined ||
      !('callback_data' in done)
    ) {
      throw new Error('нет кнопки «✅ Выполнить»');
    }
    await world.receive(
      world.updates.press(DEV, done.callback_data, place.message_id),
    );

    await say('/clock +3h');
    await say('/start');

    expect(devChat().at(-2)?.text).toStartWith('Часы: сдвиг +3 ч,');
    expect(labels(devChat().at(-1))).not.toContain('Хлеб');
  });

  test('апдейт с id персоны не от dev-аккаунта — узлу не идёт: ни ответа, ни сообщения', async () => {
    await world.receive(
      world.updates.text(RUNNER_PERSONS.anna.telegram, '/start'),
    );

    expect(world.telegram.journal.map((call) => call.method)).toEqual([
      'setMyCommands',
    ]);
    expect(logger.records.map((record) => record.level)).not.toContain('error');
  });

  test('ответ команды не ушёл (сбой порта) — приём не бросает, error без данных', async () => {
    world.telegram.throwNext();

    await say('/persona anna');

    expect(logger.records.filter((record) => record.level === 'error')).toEqual(
      [
        {
          level: 'error',
          source: 'RunnerDev',
          message: 'ответ dev-команды не отправлен',
        },
      ],
    );
  });
});

// Опрос не ждёт обработку, а разбор персонами асинхронен: порядок апдейтов
// держит dev-режим.
describe('RunnerDev — порядок приёма', () => {
  /** Приёмник dev-режима над узлом, который держит обработку до `release`. */
  const connected = () => {
    const bus = new AwaitingBus();
    const data = TempDir.create('runner-dev-order-');
    const { app, dev } = RunnerDev.assemble({
      bus,
      logger: new MemoryLogger(),
      dataDir: data.path,
      dev: DEV,
      now: () => Date.parse('2026-03-10T09:00:00+05:00'),
    });
    // Без запущенного планировщика колбэк сдвига часов отвечает неудачей.
    app.jobs.start();
    const gate = Promise.withResolvers<void>();
    const three = Promise.withResolvers<void>();
    const taken: number[] = [];
    const api = new MemoryBotApi();
    const { target } = dev.connect(api, () => ({
      receive: async (update: unknown) => {
        taken.push((update as { update_id: number }).update_id);
        if (taken.length === 3) three.resolve();
        await gate.promise;
      },
    }));
    return {
      api,
      target,
      taken,
      reached: three.promise,
      release: async () => {
        gate.resolve();
        await app.jobs.stop();
        data.dispose();
      },
    };
  };

  test('текст, нажатие, /clock, текст без ожидания — узлу по порядку, не дожидаясь его', async () => {
    const { api, target, taken, reached, release } = connected();
    const updates = new TestUpdates();
    const sent = [
      updates.text(DEV, 'раз'),
      updates.press(DEV, 'два', 1),
      updates.text(DEV, '/clock +1h'),
      updates.text(DEV, 'три'),
    ];

    const handled = sent.map((update) => target.receive(update));
    await reached;

    expect(taken).toEqual([1, 2, 4]);
    await release();
    await Promise.all(handled);
    expect(api.chat(DEV).map((line) => line.text)).toEqual([
      'Часы: сдвиг +1 ч, сейчас 10.03.2026 10:00 (Asia/Oral).',
    ]);
  });

  test('разбор отклонён — приём отклонён, следующие апдейты идут узлу', async () => {
    const { target, taken, reached, release } = connected();
    const updates = new TestUpdates();
    const broken = {
      get message(): never {
        throw new TypeError('чужой объект');
      },
    };

    const failed = target.receive(broken);
    const handled = [1, 2, 3].map((n) =>
      target.receive(updates.text(DEV, `${n}`)),
    );

    await expect(failed).rejects.toThrow('чужой объект');
    await reached;
    expect(taken).toEqual([1, 2, 3]);
    await release();
    await Promise.all(handled);
  });
});
