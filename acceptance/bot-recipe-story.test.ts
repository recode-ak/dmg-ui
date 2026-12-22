import { describe, expect, test } from 'bun:test';
import { MemoryLogger } from 'dmg-core/testing';
import { liveWalk } from 'dmg-ui/tg-bot/live';
import {
  type ChatCase,
  MemoryBotApi,
  TelegramWorld,
  TestUpdates,
} from 'dmg-ui/tg-bot/testing';
import { CALL_PERSONS, CallApp, CallBot } from './support/recipe-bot';
import { callCase } from './support/recipe-case';
import { callRunner } from './support/recipe-runner';

// Рецепт бота продукта (docs/guides/bot-recipe.md) держится этим тестом:
// код листа — строки этих файлов по порядку (`GuideTaskChecker`), импорты —
// только входы пакета, как у продукта.

/** Мир бота продукта: сборка над часами мира, узел над подставным портом. */
const callWorld = () =>
  TelegramWorld.create({
    app: (ports) => new CallApp(ports.clock),
    bot: (app, { telegram }) => new CallBot(app, telegram),
    persons: CALL_PERSONS,
    onClock: (app) => app.runDue(),
  });

describe('рецепт бота продукта — кейс в мире', () => {
  test('кейс проходит: стенограмма — шаги и что пришло каждому', async () => {
    const world = await callWorld();
    try {
      const { transcript } = await world.walk(callCase);
      expect(transcript).toContain(`
### 2. Анна жмёт «Борис»
- Анна, ответ на нажатие: «Зову: Борис»
- Борис ← сообщение 1:
  «Анна зовёт»
  [Иду]
`);
      expect(transcript).toContain('Напоминание: позови кого-нибудь');
      expect(transcript).toContain('- Борис, ответ на нажатие: «Анна узнает»');
    } finally {
      await world.cleanup();
    }
  });

  test('неудача — номер шага, подпись, что не сошлось и что пришло', async () => {
    const world = await callWorld();
    const wrong: ChatCase = {
      ...callCase,
      steps: [{ who: 'anna', say: '/start', expect: 'Здравствуй' }],
    };
    try {
      await expect(world.walk(wrong)).rejects.toThrow(
        'ChatCase «Позвать и напомнить», шаг 1 (Анна пишет «/start»): нет «Здравствуй». Пришло в чат Анна: «Привет, Анна! Кого позвать?» [Борис] [⏰ Напомнить завтра]',
      );
    } finally {
      await world.cleanup();
    }
  });

  test('напоминание — один раз: ещё сутки часов его не повторяют', async () => {
    const world = await callWorld();
    const reminders = () =>
      world
        .person('anna')
        .lines()
        .filter((line) => line.text.startsWith('Напоминание')).length;
    try {
      await world.walk(callCase);
      await world.clock('+1d');
      expect(reminders()).toBe(1);
    } finally {
      await world.cleanup();
    }
  });

  test('перезапуск узла: прежний отписан от напоминаний — одно, а не два', async () => {
    const world = await callWorld();
    const anna = world.person('anna');
    try {
      await anna.say('/start');
      await anna.press('⏰ Напомнить завтра');
      await world.restart();
      await world.clock('+1d');
      expect(
        anna.lines().filter((line) => line.text.startsWith('Напоминание')),
      ).toHaveLength(1);
    } finally {
      await world.cleanup();
    }
  });

  test('человек кейса не из persons — отказ до первого шага', async () => {
    const world = await callWorld();
    const stranger: ChatCase = {
      ...callCase,
      steps: [{ who: 'vera', say: '/start' }],
    };
    try {
      await expect(world.walk(stranger)).rejects.toThrow(
        'ChatCase «Позвать и напомнить»: шаг 1: человека «vera» нет в persons',
      );
      expect(world.telegram.journal).toEqual([]);
    } finally {
      await world.cleanup();
    }
  });

  test('схема — до прогона: лишнее поле и второе действие шага отвергнуты', () => {
    const extra = { who: 'anna', say: '/start', wait: 5 };
    const twice = { who: 'anna', say: '/start', press: 'Борис' };
    const walk = (step: object) =>
      liveWalk({ ...callCase, steps: [step] } as ChatCase);
    expect(() => walk(extra)).toThrow('ChatCase: шаг 1, wait: лишнее поле');
    expect(() => walk(twice)).toThrow(
      'ChatCase: шаг 1: ровно одно действие — say, press, pressIn, path или clock',
    );
  });
});

describe('рецепт бота продукта — dev-режим', () => {
  const DEV = 7350009999;
  const dev = () => {
    const api = new MemoryBotApi();
    const runner = callRunner(
      { CALL_BOT_DEV: String(DEV) },
      api,
      new MemoryLogger(),
    );
    runner.start();
    const updates = new TestUpdates();
    const say = (text: string) => runner.receive(updates.text(DEV, text));
    const press = (label: string) => {
      const line = api
        .chat(DEV)
        .findLast((l) => l.keyboard.flat().some((b) => b.text === label));
      const button = line?.keyboard.flat().find((b) => b.text === label);
      if (
        line === undefined ||
        button === undefined ||
        !('callback_data' in button)
      ) {
        throw new Error(`нет кнопки «${label}» в dev-чате`);
      }
      return runner.receive(
        updates.press(DEV, button.callback_data, line.message_id),
      );
    };
    const texts = () => api.chat(DEV).map((line) => line.text);
    /** Нажатие с данными `data` на последнем сообщении dev-чата. */
    const raw = (data: string) =>
      runner.receive(
        updates.press(DEV, data, api.chat(DEV).at(-1)?.message_id ?? 0),
      );
    const answers = () =>
      api.journal.flatMap((call) =>
        call.method === 'answerCallbackQuery' ? [call.params.text] : [],
      );
    return { say, press, texts, raw, answers };
  };

  test('ответы /persona и /clock — dev-аккаунту в dev-чат: их ждёт шаг 0 панели', async () => {
    const { say, texts } = dev();
    await say('/persona');
    expect(texts().at(-1)?.split('\n')[0]).toBe(
      'Персоны: /persona <номер или ключ>',
    );
    await say('/clock +1h');
    expect(texts().at(-1)).toStartWith('Часы: ');
  });

  test('нажатие с непонятными данными — «Не понял», без действия', async () => {
    const { say, texts, raw, answers } = dev();
    await say('/persona anna');
    await say('/start');
    const before = texts();
    await raw('x:boris');
    expect(answers()).toEqual(['Не понял']);
    expect(texts()).toEqual(before);
  });

  test('dev-аккаунт играет Анну: ответы персонам — в dev-чат с пометкой', async () => {
    const { say, press, texts } = dev();
    await say('/persona anna');
    await say('/start');
    await press('Борис');
    expect(texts()).toContain('→ Анна\nПривет, Анна! Кого позвать?');
    expect(texts()).toContain('→ Борис\nАнна зовёт');
  });

  test('/clock +1d — наступившее напоминание приходит Анне', async () => {
    const { say, press, texts } = dev();
    await say('/persona anna');
    await say('/start');
    await press('⏰ Напомнить завтра');
    await say('/clock +1d');
    expect(texts()).toContain('→ Анна\nНапоминание: позови кого-нибудь');
  });

  test('пустой CALL_BOT_DEV — как нет: боевой узел, без dev-режима', async () => {
    const api = new MemoryBotApi();
    const runner = callRunner({ CALL_BOT_DEV: '' }, api, new MemoryLogger());
    await runner.receive(new TestUpdates().text(DEV, '/persona'));
    expect(api.chat(DEV).map((line) => line.text)).toEqual([]);
  });

  test('боевой бот с dev-аккаунтом не стартует', () => {
    const env = { NODE_ENV: 'production', CALL_BOT_DEV: String(DEV) };
    expect(() =>
      callRunner(env, new MemoryBotApi(), new MemoryLogger()),
    ).toThrow('dev-режим — только тестовый бот');
  });

  test('без dev-аккаунта — боевой узел: персон нет, чужому — «Не знаю тебя»', async () => {
    const api = new MemoryBotApi();
    const runner = callRunner({}, api, new MemoryLogger());
    await runner.receive(new TestUpdates().text(DEV, '/start'));
    expect(api.chat(DEV).map((line) => line.text)).toEqual(['Не знаю тебя']);
  });
});

describe('рецепт бота продукта — панель живого прогона', () => {
  test('liveWalk(case) — текст скрипта для вкладки web Telegram', () => {
    expect(liveWalk(callCase)).toStartWith("(() => {\n'use strict';\n");
  });
});
