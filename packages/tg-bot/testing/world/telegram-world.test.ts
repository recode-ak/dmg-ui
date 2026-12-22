import { describe, expect, test } from 'bun:test';
import { UserCaller } from 'dmg-core';
import { TelegramWorld } from './telegram-world';
import {
  STUB_PERSONS,
  StubApp,
  StubNode,
  stubWorld,
} from './telegram-world.fixture';
import type {
  TelegramPersonData,
  TelegramWorldNode,
} from './telegram-world.types';

// Механика мира на узле-заглушке: оседание шага, нажатия по подписи, ответ
// на нажатие, сырой апдейт, перезапуск, порядок уборки, отказы объявления.
// Путь настоящего узла продукта — сквозной тест учебного проекта
// (`packages/example/src/runners/tg-bot/runner-bot.test.ts`).

const persons = STUB_PERSONS;
const ANNA = persons.anna.telegram;
const BORIS = persons.boris.telegram;
const make = stubWorld;

describe('TelegramWorld — сборка и шаг', () => {
  test('create отдаёт узлу telegram, observer и ids мира и зовёт start один раз', async () => {
    const { world, journal, built } = await make();

    expect(built).toHaveLength(1);
    expect(built[0]?.ports.telegram).toBe(world.telegram);
    expect(built[0]?.ports.observer).toBe(world.observer);
    expect(built[0]?.app).toBe(world.core.app);
    expect(journal).toEqual(['start']);
    await world.cleanup();
  });

  test('say: к возврату шага ответ узла уже в чате человека', async () => {
    const { world } = await make();

    await world.person('anna').say('привет');

    expect(world.person('anna').last().text).toBe('ответ: привет');
    await world.cleanup();
  });

  test('receive(заявка на вступление): к возврату эффект узла в чате заявителя', async () => {
    const { world } = await make();

    await world.receive(world.updates.joinRequest(-100123, ANNA));

    expect(world.person('anna').last().text).toBe('заявка принята');
    await world.cleanup();
  });

  test('receive(апдейт из одного update_id): шаг «Апдейт извне: пусто»', async () => {
    const { world } = await make();

    await world.receive({ update_id: 5 });

    expect(world.transcript()).toBe(
      '### 1. Апдейт извне: пусто\n- ничего не пришло',
    );
    await world.cleanup();
  });

  test('receive(апдейт, подпись): шаг стенограммы — с подписью вызвавшего', async () => {
    const { world } = await make();

    await world.receive(
      world.updates.joinRequest(-100123, BORIS),
      'Борис подаёт заявку',
    );

    expect(world.transcript()).toBe(
      '### 1. Борис подаёт заявку\n- Борис ← сообщение 1:\n  «заявка принята»',
    );
    await world.cleanup();
  });

  test('person: один объект на ключ, uuid — из мира ядра', async () => {
    const { world } = await make();

    expect(world.person('anna')).toBe(world.person('anna'));
    expect(world.person('anna').uuid).toBe(world.core.person('anna').uuid);
    expect(world.person('anna').data).toBe(persons.anna);
    await world.cleanup();
  });

  test('personUuid продукта: его uuid — у человека мира, в core.as() и в стенограмме именем', async () => {
    const uuids: Record<string, string> = {
      Анна: '0b7e3c1a-5d2f-4a86-9c41-7f0d2e6b8a13',
      Борис: '6f4a9d28-1c35-4e79-b0a2-5d8c3f17e964',
    };
    const { world } = await make({
      personUuid: (_key, data) => uuids[data.name] ?? '',
      caller: async (_app, uuid) => new UserCaller({ uuid }),
    });
    const anna = world.person('anna');

    await anna.say(`${anna.uuid} ${world.person('boris').uuid}`);

    expect(anna.uuid).toBe(uuids.Анна as string);
    expect((await world.core.as('anna')).subject()).toEqual({
      uuid: uuids.Анна as string,
    });
    expect(world.transcript()).toStartWith(
      '### 1. Анна пишет «‹uuid Анна› ‹uuid Борис›»',
    );
    await world.cleanup();
  });
});

describe('TelegramWorld — нажатия и ответ на нажатие', () => {
  test('press жмёт кнопку живого места — последнего сообщения с нажимаемой кнопкой', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('один');
    await anna.say('два');

    await anna.press('Ещё');

    expect(anna.place().message_id).toBe(2);
    expect(anna.answer()).toBe(`нажато: ${ANNA}:2`);
    await world.cleanup();
  });

  test('press: подписи нет в живом месте, хотя она есть в прошлом сообщении, — исключение с подписями места; кнопка-ссылка не нажимается', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('один');
    expect(anna.labels()).toEqual(['Ещё', 'Молча', 'Сайт']);
    await expect(anna.press('Нет')).rejects.toThrow(
      'TelegramWorld: Анна (anna): нет кнопки «Нет» в живом месте; есть: Ещё, Молча, Сайт',
    );
    await expect(anna.press('Сайт')).rejects.toThrow('нет кнопки «Сайт»');

    await anna.say('другое');

    await expect(anna.press('Ещё')).rejects.toThrow(
      'TelegramWorld: Анна (anna): нет кнопки «Ещё» в живом месте; есть: Другое, Глухо',
    );
    await world.cleanup();
  });

  test('pressIn жмёт кнопку старого сообщения по его тексту, хотя живое место новее', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('один');
    await anna.say('два');

    await anna.pressIn('один', 'Ещё');

    expect(anna.answer()).toBe(`нажато: ${ANNA}:1`);
    await expect(anna.pressIn('три', 'Ещё')).rejects.toThrow(
      'TelegramWorld: Анна (anna): нет сообщения с «три» и кнопкой «Ещё»',
    );
    await world.cleanup();
  });

  test('pressIn — последнее сообщение с текстом, где кнопка нажимаема: раннее с тем же текстом и новее без кнопки — мимо', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('хлеб');
    await anna.say('хлеб');
    await anna.say(`для ${ANNA}: хлеб без кнопок`);

    await anna.pressIn('хлеб', 'Ещё');

    expect(anna.last().text).toBe('хлеб без кнопок');
    expect(anna.answer()).toBe(`нажато: ${ANNA}:2`);
    await world.cleanup();
  });

  test('answer — ответ на своё последнее нажатие, а не на чужое позднее; без текста — undefined', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    const boris = world.person('boris');
    await anna.say('один');
    await boris.say('один');

    await anna.press('Ещё');
    await boris.press('Молча');

    expect(anna.answer()).toBe(`нажато: ${ANNA}:1`);
    expect(boris.answer()).toBeUndefined();
    await world.cleanup();
  });

  test('last в пустом чате и place без нажимаемой кнопки — исключение с ключом человека', async () => {
    const { world } = await make();
    const boris = world.person('boris');

    expect(() => boris.last()).toThrow(
      'TelegramWorld: Борис (boris): чат пуст',
    );
    await world.person('anna').say(`для ${BORIS}: привет`);
    expect(boris.last().text).toBe('привет');
    expect(() => boris.place()).toThrow(
      'TelegramWorld: Борис (boris): нет живого места',
    );
    await world.cleanup();
  });

  test('answer: на последнее нажатие ответа нет — исключение с ключом человека, а не ответ на прошлое', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('один');
    await anna.press('Ещё');
    await anna.say('другое');

    await anna.press('Глухо');

    expect(() => anna.answer()).toThrow(
      'TelegramWorld: Анна (anna): на последнее нажатие ответа нет',
    );
    await world.cleanup();
  });

  test('answer: порт отказал ответу на нажатие — исключение «ответа нет», а не текст отказанного ответа', async () => {
    const { world } = await make();
    const anna = world.person('anna');
    await anna.say('один');
    world.telegram.failOn('answerCallbackQuery', {
      error_code: 400,
      description: 'Bad Request: query is too old',
    });

    await anna.press('Ещё');

    expect(() => anna.answer()).toThrow(
      'TelegramWorld: Анна (anna): на последнее нажатие ответа нет',
    );
    await world.cleanup();
  });

  test('answer без нажатия — исключение', async () => {
    const { world } = await make();

    expect(() => world.person('anna').answer()).toThrow(
      'TelegramWorld: Анна (anna): ещё ничего не нажимал',
    );
    await world.cleanup();
  });
});

describe('TelegramWorld — перезапуск', () => {
  test('restart: новый узел над той же сборкой и тем же Telegram, старый закрыт и не ожидается', async () => {
    const { world, journal, built } = await make();
    await world.person('anna').say('до');

    await world.restart();
    const old = built[0]?.node.settledCalls;
    await world.person('anna').say('после');

    expect(built).toHaveLength(2);
    expect(built[1]?.app).toBe(built[0]?.app);
    expect(built[1]?.ports.telegram).toBe(world.telegram);
    expect(journal).toEqual(['start', 'close', 'start']);
    expect(built[0]?.node.settledCalls).toBe(old);
    expect(
      world
        .person('anna')
        .lines()
        .map((line) => line.text),
    ).toEqual(['ответ: до', 'ответ: после']);
    await world.cleanup();
  });

  test('счётчики мира идут дальше после restart: эпоха нового узла не повторяет старую', async () => {
    const { world, built } = await make();
    const before = built[0]?.ports.ids;
    const first = [before?.epochs(), before?.requestIds()];

    await world.restart();
    const after = built[1]?.ports.ids;

    expect(first).toEqual(['e0001', 'r-1']);
    expect([after?.epochs(), after?.requestIds()]).toEqual(['e0002', 'r-2']);
    await world.cleanup();
  });

  test('restart: bot бросил — та же ошибка, узла в мире нет, уборка не закрывает старый повторно', async () => {
    const { world, journal } = await make({ restartFails: 'bot' });

    await expect(world.restart()).rejects.toThrow('узел не собрался');
    await expect(world.person('anna').say('после')).rejects.toThrow(
      'TelegramWorld: узла нет — перезапуск не удался',
    );
    await world.cleanup();

    expect(journal).toEqual(['start', 'close', 'стоп', 'уборка']);
  });

  test('restart: start нового бросил — та же ошибка, новый закрыт сразу и однажды', async () => {
    const { world, journal } = await make({ restartFails: 'start' });

    await expect(world.restart()).rejects.toThrow('узел не запустился');
    await world.cleanup();

    expect(journal).toEqual(['start', 'close', 'close', 'стоп', 'уборка']);
  });
});

describe('TelegramWorld — часы', () => {
  test('clock(+2d): часы мира — на двое суток вперёд, onClock зван раз с прежним моментом, его событие доставлено узлом к возврату шага', async () => {
    const { world, journal } = await make();
    const before = world.core.now();

    await world.clock('+2d');

    expect(world.core.now()).toBe(world.core.time('T+2d'));
    expect(journal).toEqual(['start', `часы: ${before}`, 'задание доставлено']);
    await world.cleanup();
  });

  for (const shift of ['-1d', '+0d', '2d', '+2w']) {
    test(`clock(${shift}): отказ — часы не сдвинуты, onClock не зван`, async () => {
      const { world, journal } = await make();

      await expect(
        // @ts-expect-error — сдвиг мимо формы `+<n><m|h|d>`
        world.clock(shift),
      ).rejects.toThrow(
        `TelegramWorld: сдвиг часов — только вперёд: +<n><m|h|d>, пришло «${shift}»`,
      );

      expect(world.core.now()).toBe(world.core.time('T'));
      expect(journal).toEqual(['start']);
      await world.cleanup();
    });
  }
});

describe('TelegramWorld — уборка', () => {
  test('cleanup: событие задания из остановки доставлено до закрытия узла, уборка продукта — последней', async () => {
    const { world, journal } = await make();

    await world.cleanup();

    expect(journal).toEqual([
      'start',
      'стоп',
      'задание доставлено',
      'close',
      'уборка',
    ]);
  });

  test('cleanup при сбое оседания: узел закрыт, уборка сделана, ошибка брошена; повтор — уборка не повторяется', async () => {
    const { world, journal, built } = await make();
    built[0]?.node.failSettled();

    await expect(world.cleanup()).rejects.toThrow('сбой оседания');
    await expect(world.cleanup()).rejects.toThrow('сбой оседания');

    expect(journal.slice(-2)).toEqual(['close', 'уборка']);
    expect(journal.filter((entry) => entry === 'уборка')).toHaveLength(1);
  });

  test('bot бросил при сборке: create отказывает той же ошибкой, запуск остановлен, событие из остановки доставлено до уборки продукта', async () => {
    const journal: string[] = [];

    await expect(
      TelegramWorld.create({
        app: (ports) => new StubApp(ports, journal),
        start: (app) => {
          app.listenJobs();
          return app.start();
        },
        bot: (): TelegramWorldNode => {
          throw new Error('узел не собрался');
        },
        cleanup: () => {
          journal.push('уборка');
        },
      }),
    ).rejects.toThrow('узел не собрался');

    expect(journal).toEqual(['стоп', 'задание доставлено (сборка)', 'уборка']);
  });
});

test('start узла бросил: create отказывает той же ошибкой, узел закрыт, запуск остановлен, уборка продукта сделана', async () => {
  const journal: string[] = [];

  await expect(
    TelegramWorld.create({
      app: (ports) => new StubApp(ports, journal),
      start: (app) => app.start(),
      bot: (app, ports) => {
        const node = new StubNode(app, ports);
        node.failStart();
        return node;
      },
      cleanup: () => {
        journal.push('уборка');
      },
    }),
  ).rejects.toThrow('узел не запустился');

  expect(journal).toEqual(['close', 'стоп', 'уборка']);
});

describe('TelegramWorld — неверное объявление людей', () => {
  const declare = (people: Record<string, TelegramPersonData>) => {
    const built: string[] = [];
    const created = TelegramWorld.create({
      app: (ports) => {
        built.push('app');
        return new StubApp(ports, []);
      },
      persons: people,
      bot: (app, ports) => new StubNode(app, ports),
    });
    return { created, built };
  };

  for (const telegram of [0, -5, 1.5, Number.NaN]) {
    test(`telegram ${telegram} — отказ до сборки`, async () => {
      const { created, built } = declare({
        anna: { telegram, name: 'Анна' },
      });

      await expect(created).rejects.toThrow(
        'TelegramWorld: у «anna» telegram — целое больше 0',
      );
      expect(built).toEqual([]);
    });
  }

  test('два человека с одним telegram — отказ с обоими ключами', async () => {
    const { created } = declare({
      anna: { telegram: ANNA, name: 'Анна' },
      boris: { telegram: ANNA, name: 'Борис' },
    });

    await expect(created).rejects.toThrow(
      'TelegramWorld: «anna» и «boris» — один telegram',
    );
  });

  test('два человека с одним name — отказ с обоими ключами: стенограмма и панель различают людей по имени', async () => {
    const { created } = declare({
      anna: { telegram: ANNA, name: 'Анна' },
      anya: { telegram: BORIS, name: 'Анна' },
    });

    await expect(created).rejects.toThrow(
      'TelegramWorld: «anna» и «anya» — одно name «Анна»',
    );
  });

  test('пустое name — отказ', async () => {
    const { created } = declare({ anna: { telegram: ANNA, name: '  ' } });

    await expect(created).rejects.toThrow(
      'TelegramWorld: у «anna» пустое name',
    );
  });

  test('перевод строки в name — отказ', async () => {
    const { created } = declare({
      anna: { telegram: ANNA, name: 'Анна\nадмин' },
    });

    await expect(created).rejects.toThrow(
      'TelegramWorld: у «anna» в name перевод строки',
    );
  });

  test('типы: человек без telegram и узел без close — ошибка tsc', async () => {
    // @ts-expect-error — узел без close
    const node: TelegramWorldNode = {
      start: () => {},
      receive: async () => {},
      settled: async () => {},
    };
    const { created } = declare({
      // @ts-expect-error — у человека нет telegram
      anna: { name: 'Анна' },
    });

    expect(node.close).toBeUndefined();
    await expect(created).rejects.toThrow('telegram — целое больше 0');
  });

  test('типы: сырой апдейт — только receive, act мира закрыт', async () => {
    const { world } = await make();

    // @ts-expect-error — act мира закрыт: сырой апдейт — receive(update, label?)
    expect(typeof world.act).toBe('function');
    await world.cleanup();
  });
});
