import { describe, expect, test } from 'bun:test';
import { MemoryLogger } from 'dmg-core/testing';
import { MemoryBotApi, TestUpdates } from 'dmg-ui/tg-bot/testing';
import { DevClock } from './dev-clock';
import { DevPersonas } from './dev-personas';
import type { DevInbound, DevPersonasSpec } from './dev-personas.types';

// Подмена личности dev-режима (D-UI-213) на подставном порту: приём апдейтов
// dev-аккаунта, перенаправление исходящих персонам в dev-чат с пометкой
// адресата, нажатие — от адресата сообщения, допуск команд и след в логе.

const DEV = 7350009999;
const STRANGER = 7350006666;
const GROUP = -1001234567890;
const PERSONS = {
  anna: { telegram: 7350001234, name: 'Анна' },
  boris: { telegram: 7350005678, name: 'Борис' },
};

/** 18.12.2026 10:00 по зоне часов. */
const NOW = Date.UTC(2026, 11, 18, 5, 0);

const setup = (persons: DevPersonasSpec['persons'] = PERSONS) => {
  const logger = new MemoryLogger();
  const clock = new DevClock({
    zone: 'Asia/Oral',
    logger,
    now: () => NOW,
    onShift: () => {},
  });
  const personas = new DevPersonas({ dev: DEV, persons, logger, clock });
  const telegram = new MemoryBotApi();
  return {
    personas,
    logger,
    clock,
    telegram,
    api: personas.wrap(telegram),
    updates: new TestUpdates(),
  };
};

/** Ответ команды; иначе — бросок. */
const replyOf = (inbound: DevInbound) => {
  if (inbound.kind !== 'reply') throw new Error('ждали ответ команды');
  return inbound.reply;
};

/** Апдейт узлу; иначе — бросок. */
const updateOf = (inbound: DevInbound) => {
  if (inbound.kind !== 'update') throw new Error('ждали апдейт узлу');
  return inbound.update;
};

describe('DevPersonas — /persona', () => {
  test('/persona anna — ответ в dev-чат; следующий текст — от Анны: автор — её id и имя, полей dev-аккаунта нет, исходный апдейт цел', async () => {
    const { personas, updates } = setup();
    const reply = replyOf(
      await personas.receive(updates.text(DEV, '/persona anna')),
    );
    const raw = updates.text(DEV, 'Хлеб');
    const sent = {
      ...raw,
      message: {
        ...raw.message,
        from: {
          ...raw.message.from,
          first_name: 'Нурлан',
          last_name: 'Ахметов',
          username: 'dev_nick',
          language_code: 'kk',
          is_premium: true,
        },
      },
    };

    const update = updateOf(await personas.receive(sent)) as typeof raw;

    expect(reply).toEqual({ chat_id: DEV, text: 'Дальше ты — Анна (anna).' });
    expect(update.message.from).toEqual({
      id: 7350001234,
      is_bot: false,
      first_name: 'Анна',
    });
    expect(update.message.chat.id).toBe(7350001234);
    expect(update.message.text).toBe('Хлеб');
    expect(sent.message.from.id).toBe(DEV);
  });

  test('ключ вне персон и без ключа — список персон в ответ, персона прежняя', async () => {
    const { personas, updates } = setup();
    await personas.receive(updates.text(DEV, '/persona anna'));
    const list = [
      'Персоны: /persona <номер или ключ>',
      '',
      '1. anna — Анна',
      '2. boris — Борис',
    ];

    const unknown = replyOf(
      await personas.receive(updates.text(DEV, '/persona vera')),
    );
    const bare = replyOf(await personas.receive(updates.text(DEV, '/persona')));
    const next = updateOf(await personas.receive(updates.text(DEV, 'Хлеб')));

    expect(unknown.text).toBe(['Персоны «vera» нет.', ...list].join('\n'));
    expect(bare.text).toBe(list.join('\n'));
    expect(next).toMatchObject({ message: { from: { id: 7350001234 } } });
  });

  test('мусорный апдейт (null, undefined, примитивы, поля не объекты) — как есть, без броска', async () => {
    const { personas } = setup();

    for (const update of [
      null,
      undefined,
      'x',
      42,
      { message: null },
      { callback_query: 'x' },
    ]) {
      expect(updateOf(await personas.receive(update))).toBe(update);
    }
  });

  test('до /persona текст dev-аккаунта — как есть: dev-аккаунт сам собой', async () => {
    const { personas, updates } = setup();
    const update = updates.text(DEV, '/start');

    expect(updateOf(await personas.receive(update))).toBe(update);
  });
});

describe('DevPersonas — вид списка персон', () => {
  const list = async (
    persons: DevPersonasSpec['persons'],
    text = '/persona',
  ) => {
    const { personas, updates } = setup(persons);
    return replyOf(await personas.receive(updates.text(DEV, text))).text;
  };

  test('номер, ключ, имя и роль в скобках; без роли скобок нет, а имени на «)» — «(без роли)»', async () => {
    const text = await list({
      anna: { telegram: 1, name: 'Анна', role: 'ментор (поток 1)' },
      boris: { telegram: 2, name: 'Борис' },
      vera: { telegram: 3, name: 'Вера (Ника)' },
      gleb: { telegram: 4, name: 'Глеб (Гоша)', role: 'гость' },
    });

    expect(text).toBe(
      [
        'Персоны: /persona <номер или ключ>',
        '',
        '1. anna — Анна (ментор (поток 1))',
        '2. boris — Борис',
        '3. vera — Вера (Ника) (без роли)',
        '4. gleb — Глеб (Гоша) (гость)',
      ].join('\n'),
    );
  });

  test('номер — место в списке: смена, ответ и лог — по ключу', async () => {
    const { personas, logger, updates } = setup();

    const reply = replyOf(
      await personas.receive(updates.text(DEV, '/persona 2')),
    );
    const next = updateOf(await personas.receive(updates.text(DEV, 'Хлеб')));

    expect(reply.text).toBe('Дальше ты — Борис (boris).');
    expect(next).toMatchObject({
      message: { from: { id: PERSONS.boris.telegram } },
    });
    expect(logger.records.map((record) => record.meta)).toEqual([
      { key: 'boris' },
    ]);
  });

  test('ключ «2» важнее номера 2; ключи-числа в списке первыми — номера по этому порядку', async () => {
    const persons = {
      anna: { telegram: 1, name: 'Анна' },
      '2': { telegram: 2, name: 'Двойка' },
    };

    expect(await list(persons)).toEndWith('\n1. 2 — Двойка\n2. anna — Анна');
    expect(await list(persons, '/persona 2')).toBe('Дальше ты — Двойка (2).');
    expect(await list(persons, '/persona 1')).toBe('Дальше ты — Двойка (2).');
  });

  test.each(['0', '02', '3', '1.0', '+1'])(
    '«%s» — не номер: персоны нет и список',
    async (key) => {
      const text = await list(PERSONS, `/persona ${key}`);

      expect(text).toStartWith(
        `Персоны «${key}» нет.\nПерсоны: /persona <номер или ключ>\n\n1. anna`,
      );
    },
  );

  /** Список из двух персон длиной ровно `length` знаков UTF-16 с ролями. */
  const sized = (length: number): DevPersonasSpec['persons'] => {
    const head = 'Персоны: /persona <номер или ключ>\n\n';
    const rows = '1. a — А (🌿)\n2. b — Б (В) (без роли)';
    return {
      a: {
        telegram: 1,
        name: 'А',
        role: `🌿${'р'.repeat(length - head.length - rows.length)}`,
      },
      b: { telegram: 2, name: 'Б (В)' },
    };
  };

  test('4096 знаков UTF-16 — с ролями; 4097 — весь список без ролей, ничего не обрезано', async () => {
    const full = await list(sized(4096));
    const bare = await list(sized(4097));

    expect(full).toHaveLength(4096);
    expect(full).toContain('1. a — А (🌿р');
    expect(bare).toBe(
      'Персоны: /persona <номер или ключ>\n\n1. a — А\n2. b — Б (В) (без роли)',
    );
  });

  test('предел — на весь ответ: с первой строкой о неизвестном ключе не влезает — без ролей', async () => {
    const text = await list(sized(4096), '/persona x');

    expect(text).toStartWith('Персоны «x» нет.\n');
    expect(text).toEndWith('1. a — А\n2. b — Б (В) (без роли)');
  });
});

describe('DevPersonas — исходящие персонам', () => {
  test('sendMessage персоне — в dev-чат, первая строка — пометка адресата; сущность у имени с эмодзи — на тех же знаках', async () => {
    const vera = { telegram: 7350004321, name: 'Вера 🌿' };
    const { telegram, api } = setup({ vera });

    await api.sendMessage({
      chat_id: vera.telegram,
      text: 'Задача «Хлеб» создана.',
      entities: [{ type: 'bold', offset: 8, length: 4 }],
    });

    const [line] = telegram.chat(DEV);
    const entity = line?.entities[0];
    expect(line?.text).toBe('→ Вера 🌿\nЗадача «Хлеб» создана.');
    expect(
      line?.text.slice(
        entity?.offset,
        (entity?.offset ?? 0) + (entity?.length ?? 0),
      ),
    ).toBe('Хлеб');
    expect(telegram.chat(vera.telegram)).toEqual([]);
  });

  test('правка текста — с пометкой и сдвигом; кнопки и удаление — в dev-чат; dev-аккаунту, чужому и ответ на нажатие — как есть', async () => {
    const { telegram, api } = setup();
    const anna = PERSONS.anna.telegram;
    await api.sendMessage({ chat_id: anna, text: 'Хлеб' });

    await api.editMessageText({
      chat_id: anna,
      message_id: 1,
      text: 'Молоко',
      entities: [{ type: 'bold', offset: 0, length: 6 }],
    });
    await api.editMessageReplyMarkup({ chat_id: anna, message_id: 1 });
    await api.deleteMessage({ chat_id: anna, message_id: 1 });
    const direct = [
      { chat_id: DEV, text: 'себе' },
      { chat_id: STRANGER, text: 'чужому' },
    ];
    for (const params of direct) await api.sendMessage(params);
    await api.answerCallbackQuery({ callback_query_id: 'cq1' });

    expect(telegram.journal.slice(1, 4).map((call) => call.params)).toEqual([
      {
        chat_id: DEV,
        message_id: 1,
        text: '→ Анна\nМолоко',
        entities: [{ type: 'bold', offset: 7, length: 6 }],
      },
      { chat_id: DEV, message_id: 1 },
      { chat_id: DEV, message_id: 1 },
    ]);
    expect(telegram.journal.slice(4).map((call) => call.params)).toEqual([
      ...direct,
      { callback_query_id: 'cq1' },
    ]);
  });
});

describe('DevPersonas — «печатает» персоне', () => {
  test('sendChatAction персоне — в dev-чат, чужому чату — как есть', async () => {
    const { telegram, api } = setup();
    const anna = PERSONS.anna.telegram;

    await api.sendChatAction?.({ chat_id: anna, action: 'typing' });
    await api.sendChatAction?.({ chat_id: STRANGER, action: 'typing' });

    expect(telegram.journal.map((call) => call.params)).toEqual([
      { chat_id: DEV, action: 'typing' },
      { chat_id: STRANGER, action: 'typing' },
    ]);
  });

  test('у внутреннего порта нет sendChatAction — члена нет', () => {
    const { personas } = setup();
    const inner = new MemoryBotApi();
    Object.defineProperty(inner, 'sendChatAction', { value: undefined });

    expect('sendChatAction' in personas.wrap(inner)).toBe(false);
  });
});

describe('DevPersonas — нажатие в dev-чате', () => {
  test('нажатие на сообщении Бориса при персоне Анна — от Бориса', async () => {
    const { personas, api, updates } = setup();
    await personas.receive(updates.text(DEV, '/persona anna'));
    await api.sendMessage({
      chat_id: PERSONS.boris.telegram,
      text: 'Поручение',
    });

    const update = updateOf(
      await personas.receive(updates.press(DEV, 'e0001:do', 1)),
    );

    expect(update).toMatchObject({
      callback_query: {
        from: {
          id: PERSONS.boris.telegram,
          is_bot: false,
          first_name: 'Борис',
        },
        message: { message_id: 1, chat: { id: PERSONS.boris.telegram } },
      },
    });
  });

  test('нажатие на сообщении вне карты адресатов — как есть, не от текущей персоны', async () => {
    const { personas, api, updates } = setup();
    await api.sendMessage({ chat_id: DEV, text: 'себе' });
    await personas.receive(updates.text(DEV, '/persona anna'));
    const press = updates.press(DEV, 'e0001:do', 1);

    expect(updateOf(await personas.receive(press))).toBe(press);
  });
});

describe('DevPersonas — неверное объявление', () => {
  const create = (dev: number, persons: DevPersonasSpec['persons']) => () =>
    new DevPersonas({ dev, persons, logger: new MemoryLogger() });

  test.each([0, -5, 1.5, Number.NaN])('dev %p — отказ', (dev) => {
    expect(create(dev, PERSONS)).toThrow(
      'DevPersonas: dev — id Telegram, целое больше 0',
    );
  });

  test('персон нет — отказ', () => {
    expect(create(DEV, {})).toThrow('DevPersonas: персон нет — некого играть');
  });

  test('telegram персоны — dev-аккаунт: отказ', () => {
    expect(create(DEV, { anna: { telegram: DEV, name: 'Анна' } })).toThrow(
      'DevPersonas: у «anna» telegram dev-аккаунта',
    );
  });

  test('персона мимо формы людей мира — отказ проверки людей мира', () => {
    expect(create(DEV, { anna: { telegram: 1, name: ' ' } })).toThrow(
      'DevPersonas: у «anna» пустое name',
    );
  });

  test('перевод строки в name — отказ: пометка адресата — первая строка', () => {
    expect(create(DEV, { anna: { telegram: 1, name: 'Анна\nадмин' } })).toThrow(
      'DevPersonas: у «anna» в name перевод строки',
    );
  });

  test.each<[unknown, string]>([
    ['', 'DevPersonas: у «anna» пустое role'],
    ['  ', 'DevPersonas: у «anna» пустое role'],
    [7, 'DevPersonas: у «anna» пустое role'],
    ['ментор\nадмин', 'DevPersonas: у «anna» в role перевод строки'],
    ['ментор (поток', 'DevPersonas: у «anna» в role непарные скобки'],
    ['ментор) (поток', 'DevPersonas: у «anna» в role непарные скобки'],
  ])('role %p — отказ', (role, error) => {
    const anna = { telegram: 1, name: 'Анна', role: role as string };

    expect(create(DEV, { anna })).toThrow(error);
  });

  test('две персоны с одним name — отказ: пометку адресата панель сверяет по имени', () => {
    expect(
      create(DEV, {
        anna: { telegram: 1, name: 'Анна' },
        anya: { telegram: 2, name: 'Анна' },
      }),
    ).toThrow('DevPersonas: «anna» и «anya» — одно name «Анна»');
  });
});

describe('DevPersonas — доступ', () => {
  test('/persona и /clock от чужого аккаунта — обычный текст беседе: апдейт как есть, персона и часы прежние', async () => {
    const { personas, clock, updates } = setup();
    const commands = [
      updates.text(STRANGER, '/persona anna'),
      updates.text(STRANGER, '/clock +1d'),
    ];

    for (const update of commands) {
      expect(updateOf(await personas.receive(update))).toBe(update);
    }
    const next = updates.text(DEV, 'Хлеб');
    expect(updateOf(await personas.receive(next))).toBe(next);
    expect(clock.clock()).toBe(NOW);
  });

  test('апдейты dev-аккаунта в группе — как есть: команда не принята, текст и нажатие на номере из карты адресатов не подменены', async () => {
    const { personas, clock, api, updates } = setup();
    await api.sendMessage({
      chat_id: PERSONS.boris.telegram,
      text: 'Поручение',
    });
    const group = [
      updates.groupText(GROUP, DEV, '/persona anna'),
      updates.groupText(GROUP, DEV, '/clock +1d'),
    ];
    for (const update of group) {
      expect(updateOf(await personas.receive(update))).toBe(update);
    }
    await personas.receive(updates.text(DEV, '/persona anna'));
    const text = updates.groupText(GROUP, DEV, 'Хлеб');
    const raw = updates.press(DEV, 'e0001:do', 1);
    const press = {
      ...raw,
      callback_query: {
        ...raw.callback_query,
        message: {
          ...raw.callback_query.message,
          chat: { id: GROUP, type: 'supergroup' },
        },
      },
    };

    expect(updateOf(await personas.receive(text))).toBe(text);
    expect(updateOf(await personas.receive(press))).toBe(press);
    expect(clock.clock()).toBe(NOW);
  });

  test('апдейт с id персоны не от dev-аккаунта — в личке и в группе узлу не идёт: ignored, info с ключом без id', async () => {
    const { personas, logger, updates } = setup();
    const boris = PERSONS.boris.telegram;
    const own = updates.press(boris, 'e0001:do', 1);
    const group = updates.groupText(GROUP, boris, 'Хлеб');

    const text = await personas.receive(updates.text(boris, 'Хлеб'));
    const press = await personas.receive(own);
    const inGroup = await personas.receive(group);

    expect(text).toEqual({ kind: 'ignored' });
    expect(press).toEqual({ kind: 'ignored' });
    expect(inGroup).toEqual({ kind: 'ignored' });
    expect(logger.records).toEqual(
      Array(3).fill({
        level: 'info',
        source: 'DevPersonas',
        message: 'апдейт с id персоны не от dev-аккаунта отклонён',
        meta: { key: 'boris' },
      }),
    );
  });

  test('любой вид апдейта, где действует (from) id персоны не от dev-аккаунта, — ignored: заявка, участник, бот в группе, правка сообщения', async () => {
    const { personas, logger, updates } = setup();
    const boris = PERSONS.boris.telegram;
    const text = updates.text(boris, 'Хлеб');
    const acted = [
      updates.joinRequest(GROUP, boris),
      updates.joined(GROUP, boris, boris),
      updates.botAdded(GROUP, boris),
      { update_id: text.update_id, edited_message: text.message },
    ];
    const others = [
      updates.joinRequest(GROUP, STRANGER),
      updates.joinRequest(GROUP, DEV),
    ];

    for (const update of acted) {
      expect(await personas.receive(update)).toEqual({ kind: 'ignored' });
    }
    for (const update of others) {
      expect(updateOf(await personas.receive(update))).toBe(update);
    }
    expect(logger.records.map((record) => record.meta)).toEqual(
      Array(4).fill({ key: 'boris' }),
    );
  });

  test('след: info с ключом персоны и сдвигом часов; id Telegram нет ни в одной записи', async () => {
    const { personas, logger, updates } = setup();

    await personas.receive(updates.text(DEV, '/persona anna'));
    const reply = replyOf(
      await personas.receive(updates.text(DEV, '/clock +1d')),
    );

    expect(reply.text).toStartWith('Часы: сдвиг +1 д,');
    expect(logger.records).toEqual([
      {
        level: 'info',
        source: 'DevPersonas',
        message: 'персона',
        meta: { key: 'anna' },
      },
      {
        level: 'info',
        source: 'DevClock',
        message: 'сдвиг часов',
        meta: { byMs: 86_400_000, offsetMs: 86_400_000 },
      },
    ]);
    const ids = [DEV, PERSONS.anna.telegram, PERSONS.boris.telegram].map(
      String,
    );
    expect(
      ids.filter((id) => JSON.stringify(logger.records).includes(id)),
    ).toEqual([]);
  });
});
