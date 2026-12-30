import {
  afterEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test';
import { AgentModuleDef } from 'dmg-core/agent';
import {
  AwaitingBus,
  MemoryLogger,
  ScriptedAgentModel,
  type ScriptedReply,
  TempDir,
  testTrace,
  testUuid,
} from 'dmg-core/testing';
import { runnerWorld } from '../tg-bot/runner-world';
import { AgentApp } from './agent-app';
import { agentWorld } from './agent-world';

// Сквозной тест бота с агентом на мире Telegram: модель поддельная, поэтому
// здесь путь человека, а не содержание ответов.

/** Конфликт и неудача — тексты `dmg-ui/agent`. */
const CHANGED =
  'Ответ не пришёл: прежний разговор закончился, пока агент думал. Спроси ещё раз.';
const HOME = 'Мои задачи';
const FAILED_TEXT =
  'Сейчас ответить не получилось. Попробуй ещё раз чуть позже. Остальное в боте работает как обычно.';

/** Сообщение под вопросом исхода: весь текст и одна кнопка. */
const outcomeOf = (value: string) => ({ text: value, buttons: ['Выйти'] });

/** Чужой аккаунт вне списка бота. */
const STRANGER = 7350006666;

const text = (value: string): ScriptedReply => ({
  kind: 'text',
  text: value,
});
const failed: ScriptedReply = { kind: 'failed', reason: 'http_500' };
const offer: ScriptedReply = {
  kind: 'calls',
  calls: [{ id: '1', tool: 'offer_place', input: { place: 'tasks' } }],
};

const list: ScriptedReply = {
  kind: 'calls',
  calls: [{ id: '1', tool: 'todo__listTasks', input: {} }],
};

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function bot(...replies: ScriptedReply[]) {
  const model = new ScriptedAgentModel(...replies);
  const { world } = await agentWorld(model);
  cleanups.push(() => world.cleanup());
  return {
    world,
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
    return { kind: 'text', text: 'Поздно.' };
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

describe('сборка с агентом', () => {
  // Отписка реакций ядра ждёт начатые: обещание идёт наружу без обёртки, а тип
  // не прячет его за `void`.
  test('start отдаёт отписку самого приложения', () => {
    const dir = TempDir.create('agent-app-');
    const app = new AgentApp({
      bus: new AwaitingBus(),
      logger: new MemoryLogger(),
      model: new ScriptedAgentModel(),
      dataDir: dir.path,
      users: [],
      telegramIds: [],
    });
    const off = () => Promise.resolve();
    spyOn(app.example, 'start').mockReturnValue(off);

    const stop: () => Promise<void> = app.start();

    expect(stop).toBe(off);
    dir.dispose();
  });
});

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

  test('ссылка, @имя, /команда и разметка в ответе — как есть, без разметки', async () => {
    const answer =
      'См. https://example.com/a?b=1&c=2 и [тут](http://x.test), @someone, /start, a@b.kz, <b>не жирный</b> & *не курсив* _x_';
    const { world, anna } = await bot(text(answer));

    await anna.say('/agent где читать');

    expect(chat(anna)).toEqual([outcomeOf(answer)]);
    const [sent] = world.telegram.journal.flatMap((call) =>
      call.method === 'sendMessage' ? [call.params] : [],
    );
    expect(sent).toMatchObject({ text: answer });
    expect(sent).not.toHaveProperty('parse_mode');
    expect(sent).not.toHaveProperty('entities');
  });

  test('отказ подключения модели обычным текстом виден как ответ', async () => {
    const { anna } = await bot(text('Первый.'), text('На сегодня хватит.'));
    await anna.say('/agent раз');

    await anna.say('два');

    expect(tail(anna)).toEqual(outcomeOf('На сегодня хватит.'));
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
    return { kind: 'text', text: answer };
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
    expect(anna.last().text).toBe(FAILED_TEXT);
    expect(anna.labels()).toEqual(['Выйти']);
    await anna.say('четыре');

    expect(anna.last().text).toBe('Четвёртый.');
    expect(model.requests.map((request) => request.messages.length)).toEqual([
      1, 3, 5, 5,
    ]);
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

describe('бот с агентом: «Выйти» после исхода', () => {
  test('неудачи — начало бота', async () => {
    const { world, anna } = await bot(failed);
    await anna.say('/agent раз');
    expect(tail(anna)).toEqual(outcomeOf(FAILED_TEXT));

    await anna.press('Выйти');

    expect(title(anna)).toBe(HOME);
    expect(await remembered(world)).toEqual({});
  });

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
    const { world, anna } = await bot(
      offer,
      text(ANSWER),
      text(ANSWER),
      failed,
    );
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
    await anna.say(`${QUESTION} снова`);
    await anna.say('/assigned');
    await anna.say(`/agent`);
    await anna.press('Выйти');

    // Дальше — вопрос с неудачей.
    await anna.say(`/agent ${QUESTION}`);
    expect(tail(anna)).toEqual(outcomeOf(FAILED_TEXT));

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
