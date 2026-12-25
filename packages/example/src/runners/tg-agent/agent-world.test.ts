import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { Trace } from 'dmg-core';
import { AgentModuleDef } from 'dmg-core/agent';
import type { AgentLimits } from 'dmg-core/agent/app';
import {
  ScriptedAgentModel,
  type ScriptedReply,
  testTrace,
  testUuid,
} from 'dmg-core/testing';
import { runnerWorld } from '../tg-bot/runner-world';
import { agentWorld } from './agent-world';

// Сквозной тест бота с агентом на мире Telegram: модель поддельная, поэтому
// здесь путь человека, а не содержание ответов.

/** Начало приглашения, неудачи и отказа конфликта — тексты `dmg-ui/agent`. */
const INVITATION = 'Спроси своими словами';
const FAILED = 'Сейчас ответить не получилось.';
const CHANGED =
  'Ответ не пришёл: прежний разговор закончился, пока агент думал. Спроси ещё раз.';
const TOO_LONG = 'Символов должно быть не больше 2000';
const HOME = 'Мои задачи';
const DAY_LIMIT =
  'На сегодня вопросы агенту закончились, завтра можно снова. Остальное в боте работает как обычно.';
/** 23:00 10 марта и у людей, и в поясе пределов. */
const LATE_EVENING = Date.UTC(2026, 2, 10, 18);
const HOUR = 3_600_000;
const MINUTE = 60_000;
const MONTH_LIMIT =
  'В этом месяце вопросы агенту закончились, с 1 января можно снова. Остальное в боте работает как обычно.';
const FAILED_TEXT =
  'Сейчас ответить не получилось. Попробуй ещё раз чуть позже: этот вопрос в дневной предел не вошёл. Остальное в боте работает как обычно.';
const PAUSED =
  'Ответить пока не получается. Попробуй через час, эти вопросы в дневной предел не вошли. Остальное в боте работает как обычно.';
/** Перерыв с 18:05 по поясу людей кончается в 19:05. */
const PAUSED_AGAIN =
  'Ответить пока не получается. Попробуй после 19:05, эти вопросы в дневной предел не вошли. Остальное в боте работает как обычно.';
/** 18:05 24 декабря и у людей, и в поясе пределов. */
const EVENING = Date.UTC(2026, 11, 24, 13, 5);
const DAY = 24 * HOUR;
const FORGOTTEN = 'Прежних сообщений разговора у тебя нет.';

/** Сообщение под вопросом исхода: весь текст и одна кнопка. */
const outcomeOf = (value: string) => ({ text: value, buttons: ['Выйти'] });

/** Часы мира вперёд на `ms`. */
const later = (world: World, ms: number) =>
  world.core.setNow(world.core.now() + ms);
/** Чужой аккаунт вне списка бота. */
const STRANGER = 7350006666;

const text = (value: string): ScriptedReply => ({
  kind: 'text',
  text: value,
  cost: 1,
});
const failed: ScriptedReply = { kind: 'failed', reason: 'http_500', cost: 1 };
const offer: ScriptedReply = {
  kind: 'calls',
  calls: [{ id: '1', tool: 'offer_place', input: { place: 'tasks' } }],
  cost: 1,
};

const list: ScriptedReply = {
  kind: 'calls',
  calls: [{ id: '1', tool: 'todo__listTasks', input: {} }],
  cost: 1,
};

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function bot(...replies: ScriptedReply[]) {
  return limitedBot(undefined, ...replies);
}

/** Бот с пределами расхода `limits` и часами, которые переводит тест. */
async function limitedBot(
  limits: Partial<AgentLimits> | undefined,
  ...replies: ScriptedReply[]
) {
  const model = new ScriptedAgentModel(...replies);
  const { world, dir } = await agentWorld(
    model,
    [],
    limits && { perMonth: 1000, timeZone: 'Asia/Almaty', ...limits },
  );
  cleanups.push(() => world.cleanup());
  return {
    world,
    dir,
    model,
    anna: world.person('anna'),
    boris: world.person('boris'),
  };
}

type Person = Awaited<ReturnType<typeof bot>>['anna'];
type World = Awaited<ReturnType<typeof bot>>['world'];

/** Вызов приложения от имени человека, мимо бота. */
async function asPerson(world: World, key: 'anna' | 'boris') {
  const { api, callers } = world.core.app.example;
  const caller = await callers.resolve(testUuid(key), testTrace());
  if (!caller.ok) throw new Error(`нет человека ${key}`);
  return { api, caller: caller.value };
}

/** Что агент помнит о разговоре Анны. */
async function remembered(world: World) {
  const { api, caller } = await asPerson(world, 'anna');
  const reply = await api.dispatch(
    AgentModuleDef,
    { uc: 'getAnswer', input: {} },
    caller,
    testTrace(),
  );
  if (!reply.ok) throw new Error(reply.error.code);
  return reply.value;
}

/** Ответ модели, пока готовился который Анна закончила разговор. */
const endedMeanwhile =
  (world: () => World): ScriptedReply =>
  async () => {
    const { api, caller } = await asPerson(world(), 'anna');
    const done = await api.dispatch(
      AgentModuleDef,
      { uc: 'endTalk', input: {} },
      caller,
      testTrace(),
    );
    if (!done.ok) throw new Error(done.error.code);
    return { kind: 'text', text: 'Поздно.', cost: 1 };
  };

/** Ответы инструментов, которые модель получила запросом `n`. */
function results(model: ScriptedAgentModel, n: number) {
  const last = asked(model, n)?.at(-1);
  if (last?.role !== 'tools') throw new Error('нет ответов инструментов');
  return last.results;
}

/** Сообщения запроса `n` к модели. */
const asked = (model: ScriptedAgentModel, n = 0) => model.requests[n]?.messages;

/** Переписка чата глазами человека: тексты и кнопки под ними. */
const chat = (person: Person) =>
  person.lines().map((line) => ({
    text: line.text,
    buttons: line.keyboard.flat().map((button) => button.text),
  }));

const tail = (person: Person) => chat(person).at(-1);

const title = (person: Person) => person.last().text.split('\n')[0];

describe('бот с агентом: спросить', () => {
  test('/agent с вопросом — ответ одним сообщением, модели ровно этот вопрос', async () => {
    const { model, anna } = await bot(text('Три задачи.'));

    await anna.say('/agent сколько у меня задач');

    expect(chat(anna)).toEqual([{ text: 'Три задачи.', buttons: ['Выйти'] }]);
    expect(asked(model)).toEqual([
      { role: 'user', text: 'сколько у меня задач' },
    ]);
  });

  test('/agent без вопроса — приглашение и «Выйти», следующий текст отвечен', async () => {
    const { model, anna } = await bot(text('Три задачи.'));

    await anna.say('/agent');
    expect(chat(anna)).toMatchSnapshot();
    expect(model.requests).toHaveLength(0);

    await anna.say('сколько у меня задач');

    expect(chat(anna).slice(1)).toEqual([
      { text: 'Три задачи.', buttons: ['Выйти'] },
    ]);
    expect(chat(anna)[0]?.buttons).toEqual([]);
    expect(asked(model)).toEqual([
      { role: 'user', text: 'сколько у меня задач' },
    ]);
  });

  test('продолжение: модель получает прежний обмен, у прежнего ответа кнопок нет', async () => {
    const { model, anna } = await bot(text('Первый.'), text('Второй.'));

    await anna.say('/agent раз');
    await anna.say('два');

    expect(asked(model, 1)).toEqual([
      { role: 'user', text: 'раз' },
      { role: 'agent', text: 'Первый.' },
      { role: 'user', text: 'два' },
    ]);
    expect(chat(anna)).toEqual([
      { text: 'Первый.', buttons: [] },
      { text: 'Второй.', buttons: ['Выйти'] },
    ]);
  });

  test('/agent заново — разговор с начала', async () => {
    const { model, anna } = await bot(text('Первый.'), text('Второй.'));

    await anna.say('/agent раз');
    await anna.say('/agent два');

    expect(asked(model, 1)).toEqual([{ role: 'user', text: 'два' }]);
    expect(tail(anna)).toEqual({ text: 'Второй.', buttons: ['Выйти'] });
  });

  test('ответ длиннее предела канала обрезан до 4096', async () => {
    const { anna } = await bot(text('я'.repeat(5000)));

    await anna.say('/agent много');

    expect(anna.last().text).toHaveLength(4096);
  });
});

describe('бот с агентом: данные приложения', () => {
  test('агент читает задачи спросившего: Анне — её задача, Борису — пусто', async () => {
    const { world, model, anna, boris } = await bot(
      list,
      text('Одна.'),
      list,
      text('Ни одной.'),
    );
    const { api, caller } = await asPerson(world, 'anna');
    const made = await api.dispatchByName(
      'todo',
      { uc: 'createTask', input: { title: 'Молоко' } as never },
      caller,
      testTrace(),
    );
    if (!made.ok) throw new Error(made.error.code);
    const { taskId } = made.value as { taskId: string };

    await anna.say('/agent что у меня');
    await boris.say('/agent что у меня');

    // Название помечено `F.sensitive` — модель получает его скрытым.
    expect(JSON.parse(results(model, 1)[0]?.text ?? '')).toEqual([
      expect.objectContaining({ uuid: taskId, title: '[redacted]' }),
    ]);
    expect(JSON.parse(results(model, 3)[0]?.text ?? '')).toEqual([]);
  });
});

describe('бот с агентом: место', () => {
  test('переход к месту, «Назад» возвращает к ответу, следующий ответ без места', async () => {
    const { anna } = await bot(offer, text('Вот они.'), text('Ещё.'));

    await anna.say('/agent где мои задачи');
    expect(chat(anna)).toEqual([
      { text: 'Вот они.', buttons: [HOME, 'Выйти'] },
    ]);

    await anna.press(HOME);
    expect(chat(anna)[0]).toEqual({
      text: `Вот они.\n-----\nТвой выбор: ${HOME}`,
      buttons: [],
    });
    expect(title(anna)).toBe(HOME);
    expect(anna.labels()).toContain('Назад');
    expect(anna.labels()).not.toContain('Выйти');

    await anna.press('Назад');
    expect(anna.last().text).toBe('Вот они.');
    expect(anna.labels()).toEqual([HOME, 'Выйти']);

    await anna.say('а ещё?');
    expect(tail(anna)).toEqual({ text: 'Ещё.', buttons: ['Выйти'] });
  });
});

describe('бот с агентом: выйти', () => {
  test.each([
    ['кнопкой «Выйти»', (anna: Person) => anna.press('Выйти')],
    ['командой /cancel', (anna: Person) => anna.say('/cancel')],
  ])(
    '%s — начало бота, разговор забыт, текст мимо агента',
    async (_, leave) => {
      const { world, model, anna } = await bot(
        text('Первый.'),
        text('Второй.'),
      );
      await anna.say('/agent раз');
      expect(await remembered(world)).toEqual({
        answer: { text: 'Первый.' },
      });

      await leave(anna);
      expect(title(anna)).toBe(HOME);
      expect(await remembered(world)).toEqual({});

      await anna.say('просто текст');
      expect(model.requests).toHaveLength(1);
      expect(anna.labels()).toContain('просто текст');

      await anna.say('/agent два');
      expect(asked(model, 1)).toEqual([{ role: 'user', text: 'два' }]);
    },
  );

  test('после «Выйти» ответ остаётся в чате с припиской', async () => {
    const { anna } = await bot(text('Первый.'));
    await anna.say('/agent раз');

    await anna.press('Выйти');

    expect(chat(anna)[0]).toEqual({
      text: 'Первый.\n-----\nТвой выбор: Выйти',
      buttons: [],
    });
  });

  test.each(['/start', '/assigned'])(
    '%s посреди разговора — свой экран, текст агенту не идёт',
    async (command) => {
      const { model, anna } = await bot(text('Первый.'));
      await anna.say('/agent раз');

      await anna.say(command);
      await anna.say('просто текст');

      expect(model.requests).toHaveLength(1);
    },
  );

  test('/help — справка со строкой про /cancel, агент слушает дальше', async () => {
    const { model, anna } = await bot(text('Первый.'), text('Второй.'));
    await anna.say('/agent раз');

    await anna.say('/help');
    expect(anna.lines().at(-1)?.text).toContain('/cancel — Выйти');

    await anna.say('два');
    expect(asked(model, 1)).toHaveLength(3);
    expect(tail(anna)).toEqual({ text: 'Второй.', buttons: ['Выйти'] });
  });
});

/** Ответ модели текстом, придержанный до `release`; `reached` — модель спрошена. */
const held = (answer: string) => {
  const reached = Promise.withResolvers<void>();
  const open = Promise.withResolvers<void>();
  const script: ScriptedReply = async () => {
    reached.resolve();
    await open.promise;
    return { kind: 'text', text: answer, cost: 1 };
  };
  return { script, reached: reached.promise, release: () => open.resolve() };
};

describe('бот с агентом: нажатие, пока готовится ответ', () => {
  /** Вопрос задан, модель думает; `presses` нажаты, затем ответ. */
  const during = async (
    anna: Person,
    slow: ReturnType<typeof held>,
    ...presses: string[]
  ) => {
    const asked = anna.say('ещё');
    await slow.reached;
    const pressed = presses.map((label) => anna.press(label));
    slow.release();
    await Promise.all([asked, ...pressed]);
  };

  test.each([
    ['приглашения', '/agent'],
    ['ответа', '/agent раз'],
  ])('«Выйти» с %s — начало бота, разговор забыт', async (_, command) => {
    const slow = held('Поздний.');
    const replies = command === '/agent' ? [] : [text('Первый.')];
    const { world, anna } = await bot(...replies, slow.script);
    await anna.say(command);

    await during(anna, slow, 'Выйти');

    expect(title(anna)).toBe(HOME);
    expect(await remembered(world)).toEqual({});
  });

  test('три разговора подряд: «Выйти» до ответа выходит каждый раз', async () => {
    const slow = [held('Раз.'), held('Два.'), held('Три.')];
    const { world, anna } = await bot(...slow.map((one) => one.script));

    for (const one of slow) {
      await anna.say('/agent');
      await during(anna, one, 'Выйти');

      expect(title(anna)).toBe(HOME);
      expect(await remembered(world)).toEqual({});
    }
  });

  test('двойное «Выйти» — выход один раз', async () => {
    const slow = held('Поздний.');
    const { world, anna } = await bot(text('Первый.'), slow.script);
    await anna.say('/agent раз');

    await during(anna, slow, 'Выйти', 'Выйти');

    expect(title(anna)).toBe(HOME);
    expect(await remembered(world)).toEqual({});
    expect(
      chat(anna).filter((line) => line.text.startsWith(HOME)),
    ).toHaveLength(1);
  });

  const offering = (answer: string) => [offer, text(answer)] as const;

  test('кнопка места есть в новом ответе — место, «Назад» — новый ответ', async () => {
    const slow = held('Новый.');
    const { anna } = await bot(...offering('Первый.'), offer, slow.script);
    await anna.say('/agent раз');

    await during(anna, slow, HOME);

    expect(title(anna)).toBe(HOME);
    await anna.press('Назад');
    expect(anna.last().text).toBe('Новый.');
    expect(anna.labels()).toEqual([HOME, 'Выйти']);
  });

  test('места в новом ответе нет — «Экран обновился.» и ответ', async () => {
    const slow = held('Новый.');
    const { anna } = await bot(...offering('Первый.'), slow.script);
    await anna.say('/agent раз');

    await during(anna, slow, HOME);

    expect(tail(anna)).toEqual({
      text: 'Экран обновился.\n\nНовый.',
      buttons: ['Выйти'],
    });
  });
});

describe('бот с агентом: неудачи', () => {
  test('модель не ответила — текст неудачи, неудачный обмен в разговор не вошёл', async () => {
    const { model, anna } = await bot(
      text('Первый.'),
      text('Второй.'),
      failed,
      text('Четвёртый.'),
    );

    await anna.say('/agent раз');
    await anna.say('два');
    await anna.say('три');
    expect(anna.last().text).toStartWith(FAILED);
    expect(anna.labels()).toEqual(['Выйти']);
    await anna.say('четыре');

    expect(anna.last().text).toBe('Четвёртый.');
    expect(model.requests.map((request) => request.messages.length)).toEqual([
      1, 3, 5, 5,
    ]);
  });

  test('вопрос длиннее 2000 после ответа — отказ, прежний ответ, агент слушает', async () => {
    const { model, anna } = await bot(text('Первый.'), text('Второй.'));
    await anna.say('/agent раз');

    await anna.say('я'.repeat(2001));

    expect(model.requests).toHaveLength(1);
    expect(anna.last().text).toContain(TOO_LONG);
    expect(anna.last().text).toContain('Первый.');
    expect(anna.labels()).toEqual(['Выйти']);
    await anna.say('два');
    expect(tail(anna)).toEqual({ text: 'Второй.', buttons: ['Выйти'] });
  });

  test('/agent с вопросом длиннее 2000 — отказ и приглашение, агент слушает', async () => {
    const { model, anna } = await bot(text('Первый.'));

    await anna.say(`/agent ${'я'.repeat(2001)}`);

    expect(model.requests).toHaveLength(0);
    expect(anna.last().text).toContain(TOO_LONG);
    expect(anna.last().text).toContain(INVITATION);
    await anna.say('раз');
    expect(tail(anna)).toEqual({ text: 'Первый.', buttons: ['Выйти'] });
  });

  test('разговор изменился, пока шёл ответ, — просьба спросить ещё раз', async () => {
    let world!: World;
    const ended = endedMeanwhile(() => world);
    const made = await bot(ended, text('Теперь.'));
    world = made.world;
    const { anna } = made;

    await anna.say('/agent раз');
    expect(tail(anna)).toEqual({ text: CHANGED, buttons: ['Выйти'] });

    await anna.say('два');
    expect(tail(anna)).toEqual({ text: 'Теперь.', buttons: ['Выйти'] });
  });
});

describe('бот с агентом: пределы', () => {
  test('дневной предел: отказ без модели, после полуночи разговор продолжен', async () => {
    const { world, model, anna, boris } = await limitedBot(
      { perDay: 2 },
      text('Первый.'),
      text('Второй.'),
      text('Борису.'),
      text('Третий.'),
    );
    world.core.setNow(LATE_EVENING);

    await anna.say('/agent раз');
    await anna.say('два');
    await anna.say('три');
    expect(tail(anna)).toEqual(outcomeOf(DAY_LIMIT));
    expect(model.requests).toHaveLength(2);

    await anna.say('ещё');
    expect(tail(anna)).toEqual(outcomeOf(DAY_LIMIT));
    expect(model.requests).toHaveLength(2);

    await boris.say('/agent вопрос');
    expect(tail(boris)).toEqual(outcomeOf('Борису.'));

    later(world, 2 * HOUR);
    await anna.say('четыре');

    expect(tail(anna)).toEqual(outcomeOf('Третий.'));
    expect(asked(model, 3)).toEqual([
      { role: 'user', text: 'раз' },
      { role: 'agent', text: 'Первый.' },
      { role: 'user', text: 'два' },
      { role: 'agent', text: 'Второй.' },
      { role: 'user', text: 'четыре' },
    ]);
  });

  test('при дневном пределе /start открывает задачи', async () => {
    const { world, anna } = await limitedBot({ perDay: 1 }, text('Первый.'));
    world.core.setNow(LATE_EVENING);
    await anna.say('/agent раз');
    await anna.say('два');
    expect(tail(anna)).toEqual(outcomeOf(DAY_LIMIT));

    await anna.say('/start');

    expect(title(anna)).toBe(HOME);
  });

  test('/agent с вопросом при пределе — без приглашения, назавтра разговор с начала', async () => {
    const { world, model, anna } = await limitedBot(
      { perDay: 1 },
      text('Первый.'),
      text('Третий.'),
    );
    world.core.setNow(LATE_EVENING);
    await anna.say('/agent раз');

    await anna.say('/agent два');

    expect(tail(anna)).toEqual(outcomeOf(DAY_LIMIT));
    expect(JSON.stringify(chat(anna))).not.toContain(INVITATION);
    expect(model.requests).toHaveLength(1);

    later(world, 2 * HOUR);
    await anna.say('три');

    expect(asked(model, 1)).toEqual([{ role: 'user', text: 'три' }]);
  });

  test('месячный предел общий: после вопроса Анны отказ Борису — «с 1 января»', async () => {
    const { world, model, anna, boris } = await limitedBot(
      { perMonth: 1 },
      text('Первый.'),
    );
    world.core.setNow(EVENING);
    await anna.say('/agent раз');

    await boris.say('/agent два');

    expect(tail(boris)).toEqual(outcomeOf(MONTH_LIMIT));
    expect(model.requests).toHaveLength(1);
  });

  test('пояс человека свой: срок — его время и дата', async () => {
    const model = new ScriptedAgentModel(text('Первый.'));
    const { world } = await agentWorld(
      model,
      [],
      { perMonth: 1, timeZone: 'Asia/Almaty' },
      'Europe/Moscow',
    );
    cleanups.push(() => world.cleanup());
    const anna = world.person('anna');
    world.core.setNow(EVENING);
    await anna.say('/agent раз');

    await anna.say('два');

    expect(tail(anna)).toEqual(
      outcomeOf(
        'В этом месяце вопросы агенту закончились, 31 декабря после 22:00 по твоему времени можно снова. Остальное в боте работает как обычно.',
      ),
    );
  });

  test('три неудачи — перерыв на час, задачи в это время открываются', async () => {
    const { world, model, anna } = await bot(
      failed,
      failed,
      failed,
      text('Ожил.'),
    );
    world.core.setNow(EVENING);

    await anna.say('/agent раз');
    expect(tail(anna)).toEqual(outcomeOf(FAILED_TEXT));
    await anna.say('два');
    expect(tail(anna)).toEqual(outcomeOf(FAILED_TEXT));
    await anna.say('три');
    expect(tail(anna)).toEqual(outcomeOf(PAUSED));

    later(world, HOUR / 3);
    await anna.say('четыре');
    expect(tail(anna)).toEqual(outcomeOf(PAUSED_AGAIN));
    expect(model.requests).toHaveLength(3);

    await anna.say('/assigned');
    expect(anna.last().text).not.toContain('Ответить пока не получается');
    expect(anna.labels()).not.toContain('Выйти');

    later(world, (2 * HOUR) / 3);
    await anna.say('/agent пять');
    expect(tail(anna)).toEqual(outcomeOf('Ожил.'));
  });
});

describe('бот с агентом: «Выйти» после исхода', () => {
  type Outcome = readonly [
    name: string,
    limits: Partial<AgentLimits> | undefined,
    replies: readonly ScriptedReply[],
    questions: number,
    shown: string,
  ];
  const outcomes: readonly Outcome[] = [
    ['дневного предела', { perDay: 1 }, [text('Да.')], 2, DAY_LIMIT],
    ['месячного предела', { perMonth: 1 }, [text('Да.')], 2, MONTH_LIMIT],
    ['неудачи', undefined, [failed], 1, FAILED_TEXT],
    ['объявления перерыва', undefined, [failed, failed, failed], 3, PAUSED],
    ['вопроса в перерыв', undefined, [failed, failed, failed], 4, PAUSED_AGAIN],
  ];

  test.each(outcomes)(
    '%s — начало бота',
    async (_, limits, replies, questions, shown) => {
      const { world, anna } = await limitedBot(limits, ...replies);
      world.core.setNow(EVENING);
      await anna.say('/agent раз');
      for (let n = 1; n < questions; n++) await anna.say('ещё');
      expect(tail(anna)).toEqual(outcomeOf(shown));

      await anna.press('Выйти');

      expect(title(anna)).toBe(HOME);
      expect(await remembered(world)).toEqual({});
    },
  );

  test('конфликта — начало бота', async () => {
    let world!: World;
    const made = await bot(endedMeanwhile(() => world));
    world = made.world;
    const { anna } = made;
    await anna.say('/agent раз');
    expect(tail(anna)).toEqual(outcomeOf(CHANGED));

    await anna.press('Выйти');

    expect(title(anna)).toBe(HOME);
  });
});

/** Прогон задания забывания: сколько разговоров стёрто. */
async function forgetTalks(world: World) {
  const [job] = AgentModuleDef.jobs;
  if (job === undefined) throw new Error('нет задания забывания');
  const done = await world.core.app.example.api.runJob(
    AgentModuleDef,
    job,
    Trace.forJob(job),
  );
  if (!done.ok) throw new Error(done.error.code);
  return done.value;
}

describe('бот с агентом: забывание через сутки', () => {
  test.each([
    ['без задания', async () => {}],
    [
      'после задания',
      async (world: World) => {
        expect(await forgetTalks(world)).toMatchObject({ processed: 1 });
      },
    ],
  ])(
    '%s — модель получает один вопрос и строку о забытом разговоре',
    async (_, sweep) => {
      const { world, model, anna } = await bot(
        offer,
        text('Вот они.'),
        text('Не помню.'),
      );
      world.core.setNow(EVENING);
      await anna.say('/agent где мои задачи');

      later(world, DAY);
      await sweep(world);
      await anna.say('а ещё?');

      expect(asked(model, 2)).toEqual([{ role: 'user', text: 'а ещё?' }]);
      expect(model.requests[2]?.system).toContain(FORGOTTEN);
      expect(tail(anna)).toEqual(outcomeOf('Не помню.'));
    },
  );

  test('/start и снова /agent через сутки — приглашение', async () => {
    const { world, anna } = await bot(text('Первый.'));
    world.core.setNow(EVENING);
    await anna.say('/agent раз');
    later(world, DAY);

    await anna.say('/start');
    await anna.say('/agent');

    expect(anna.last().text).toStartWith(INVITATION);
    expect(anna.labels()).toEqual(['Выйти']);
  });

  test('«Назад» из места через сутки — приглашение, а не старый ответ', async () => {
    const { world, anna } = await bot(offer, text('Вот они.'));
    world.core.setNow(EVENING);
    await anna.say('/agent где мои задачи');
    await anna.press(HOME);
    later(world, DAY);

    await anna.press('Назад');

    expect(anna.last().text).toStartWith(INVITATION);
    expect(anna.labels()).toEqual(['Выйти']);
  });
});

describe('бот с агентом: битый файл «Вопросов»', () => {
  test('вопрос — «Внутренняя ошибка», модель не зовётся, /start работает', async () => {
    const { dir, model, anna } = await bot();
    await Bun.write(join(dir.path, 'agent-questions.json'), '[{}]');

    await anna.say('/agent раз');

    expect(anna.last().text).toContain('Внутренняя ошибка');
    expect(model.requests).toHaveLength(0);

    await anna.say('/start');
    expect(title(anna)).toBe(HOME);
  });
});

describe('бот с агентом: доступ и следы', () => {
  test('человек вне приложения — отказ, модель не зовётся', async () => {
    const model = new ScriptedAgentModel();
    const { world } = await agentWorld(model, ['boris']);
    cleanups.push(() => world.cleanup());
    const boris = world.person('boris');

    await boris.say('/agent раз');

    expect(chat(boris)).toEqual([
      {
        text: expect.stringContaining('Вызов не разрешён'),
        buttons: ['Повторить', 'В начало'],
      },
    ]);
    expect(model.requests).toHaveLength(0);
  });

  test('неизвестный боту — ни сообщения, ни обращения к модели', async () => {
    const { world, model } = await bot();

    await world.receive(world.updates.text(STRANGER, '/agent раз'));

    expect(
      world.telegram.journal.filter((call) => call.method === 'sendMessage'),
    ).toEqual([]);
    expect(model.requests).toHaveLength(0);
  });

  test('разговоры людей раздельные', async () => {
    const { model, anna, boris } = await bot(
      text('Анне.'),
      text('Борису.'),
      text('Анне ещё.'),
    );

    await anna.say('/agent вопрос Анны');
    await boris.say('/agent вопрос Бориса');
    await anna.say('ещё Анны');

    expect(asked(model, 1)).toEqual([{ role: 'user', text: 'вопрос Бориса' }]);
    expect(asked(model, 2)).toEqual([
      { role: 'user', text: 'вопрос Анны' },
      { role: 'agent', text: 'Анне.' },
      { role: 'user', text: 'ещё Анны' },
    ]);
  });

  test('ни вопроса, ни ответа нет в снимках бесед, записях наблюдателя и логах', async () => {
    const QUESTION = 'приметный-вопрос-человека';
    const ANSWER = 'приметный-ответ-агента';
    const { world, anna, boris } = await limitedBot(
      { perDay: 2, perMonth: 6 },
      offer,
      text(ANSWER),
      failed,
      failed,
      failed,
      text(ANSWER),
      text(ANSWER),
    );
    world.core.setNow(LATE_EVENING - 12 * HOUR);
    const snapshots: string[] = [];
    const { store } = world.core.app;
    const save = store.save.bind(store);
    spyOn(store, 'save').mockImplementation((peer, snapshot) => {
      snapshots.push(JSON.stringify(snapshot));
      return save(peer, snapshot);
    });

    await anna.say(`/agent ${QUESTION}`);
    await anna.press(HOME);
    await anna.press('Назад');
    await anna.say('/help');
    later(world, MINUTE);
    await anna.say(`${QUESTION} снова`);
    await anna.say('/assigned');
    await anna.say(`/agent`);
    await anna.press('Выйти');

    // Дальше — вопрос под каждым исходом.
    const ended = async (question: string, shown: string) => {
      later(world, MINUTE);
      await anna.say(question);
      expect(tail(anna)).toEqual(outcomeOf(shown));
    };
    await ended(`/agent ${QUESTION}`, FAILED_TEXT);
    await ended(QUESTION, PAUSED);
    await ended(QUESTION, expect.stringContaining('Попробуй после'));
    later(world, HOUR);
    await anna.say(QUESTION);
    await ended(QUESTION, DAY_LIMIT);
    await boris.say(`/agent ${QUESTION}`);
    await ended(QUESTION, expect.stringContaining('с 1 апреля можно снова'));

    const dumps = [snapshots, world.observer.records, world.core.logs] as const;
    for (const dump of dumps) {
      expect(dump.length).toBeGreaterThan(0);
      expect(JSON.stringify(dump)).not.toContain(QUESTION);
      expect(JSON.stringify(dump)).not.toContain(ANSWER);
    }
  });

  test('перезапуск узла посреди разговора: следующий текст идёт агенту', async () => {
    const { world, model, anna } = await bot(text('Первый.'), text('Второй.'));
    await anna.say('/agent раз');

    await world.restart();
    await anna.say('два');

    expect(asked(model, 1)).toHaveLength(3);
    expect(tail(anna)).toEqual({ text: 'Второй.', buttons: ['Выйти'] });
  });
});

describe('бот с агентом и без: меню команд', () => {
  const commands = (world: Awaited<ReturnType<typeof bot>>['world']) =>
    world.telegram.journal.flatMap((call) =>
      call.method === 'setMyCommands'
        ? call.params.commands.map(({ command }) => command)
        : [],
    );

  test('с агентом команда agent в меню', async () => {
    const { world } = await bot();

    expect(commands(world)).toContain('agent');
  });

  test('без агента команды нет, а /agent — как любая неизвестная', async () => {
    const reply = async (message: string) => {
      const { world } = await runnerWorld();
      cleanups.push(() => world.cleanup());
      const anna = world.person('anna');
      await anna.say(message);
      return { commands: commands(world as never), lines: chat(anna as never) };
    };

    const agent = await reply('/agent раз');
    const unknown = await reply('/nonsense раз');

    expect(agent.commands).not.toContain('agent');
    expect(agent.lines).toEqual(unknown.lines);
  });
});

describe('бот с агентом: справка разговора', () => {
  test('/help говорит, как спросить', async () => {
    const { anna } = await bot();
    await anna.say('/agent');

    await anna.say('/help');

    expect(anna.lines().at(-1)?.text).toMatchSnapshot();
  });
});
