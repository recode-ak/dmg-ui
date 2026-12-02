import { describe, expect, test } from 'bun:test';
import { err, ok } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { MemoryMessenger } from '../../testing';
import type {
  CommunityPort,
  MessengerCapabilities,
  MessengerPort,
} from '../messenger/messenger.types';
import { CommunityTopics } from './community-topics';

// Прямой вызов тем сообщества по ключу домена (D-UI-140): `create`, `rename`,
// `remove` — перевод ключа в handle группы (`handles`), мессенджер должен
// объявлять `community.topic`, название подгоняется под лимит, лог без данных
// (ERR-07). Не бросает (ERR-01): недоставка — значение. Отсева повторов у
// класса нет: повтор вызова — повтор вызова порта. Мессенджер — подставной
// `MemoryMessenger.editing()` (лимит названия — 128 графем).

const KEY = testUuid(9);
const GROUP = 'group-handle-1';
const EDITING = MemoryMessenger.editing().capabilities;
const SECRET = 'секрет-';

/** Название длиннее лимита 128 графем; по нему видно, попал ли текст в лог. */
const LONG = SECRET.repeat(30);

/** Поведение ловушки лога: ни ключа, ни handle группы или темы, ни названия. */
const lacks = (logger: MemoryLogger, values: readonly string[]) => {
  const json = JSON.stringify(logger.records);
  for (const value of values) expect(json).not.toContain(value);
};

type Names = 'createTopic' | 'renameTopic' | 'deleteTopic';

/** Мессенджер, у которого перечисленные методы порта сообщества бросают `error`. */
const breaking = (error: Error, ...names: readonly Names[]): MessengerPort => {
  const base = MemoryMessenger.editing();
  const community = base.community;
  if (community === undefined) throw new Error('у editing нет порта');
  const broken: CommunityPort = { ...community };
  for (const name of names) {
    Object.assign(broken, {
      [name]: async () => {
        throw error;
      },
    });
  }
  return Object.assign(Object.create(base) as MessengerPort, {
    community: broken,
  });
};

/** Сборка на мессенджере `messenger` (по умолчанию — editing); `handles` знает только `KEY`. */
const setup = (
  options: {
    readonly messenger?: MessengerPort;
    readonly handles?: (key: string) => Promise<string | undefined>;
  } = {},
) => {
  const editing = MemoryMessenger.editing();
  const logger = new MemoryLogger();
  const handled: string[] = [];
  const topics = new CommunityTopics({
    messenger: options.messenger ?? editing,
    handles:
      options.handles ??
      (async (key) => {
        handled.push(key);
        return key === KEY ? GROUP : undefined;
      }),
    logger,
  });
  return { topics, editing, logger, handled };
};

/** Возможности editing без `community.topic`. */
const withoutTopic = (): MessengerCapabilities => {
  const { topic: _topic, ...community } = EDITING.community;
  return { ...EDITING, community };
};

describe('CommunityTopics — create', () => {
  test('handle темы из порта; порт получил handle группы из handles(key) и название; записей лога нет', async () => {
    const { topics, editing, logger, handled } = setup();

    expect(await topics.create(KEY, 'Поток 7')).toEqual(ok('t1'));

    expect(handled).toEqual([KEY]);
    expect(editing.journal).toEqual([
      {
        op: 'topic',
        operation: 'createTopic',
        community: GROUP,
        title: 'Поток 7',
      },
    ]);
    expect(editing.topics(GROUP)).toEqual([
      { handle: 't1', title: 'Поток 7', messages: [] },
    ]);
    expect(logger.records).toEqual([]);
  });

  test.each(['blocked', 'unavailable', 'rejected'] as const)(
    'порт отказал (%s) — та же причина, темы нет, записей лога нет',
    async (reason) => {
      const { topics, editing, logger } = setup();
      editing.failNext(reason);

      expect(await topics.create(KEY, 'Поток 7')).toEqual(err({ reason }));

      expect(editing.topics(GROUP)).toEqual([]);
      expect(logger.records).toEqual([]);
    },
  );

  test('название ровно по лимиту (128 графем) — не обрезано, записей лога нет', async () => {
    const { topics, editing, logger } = setup();
    const edge = 'я'.repeat(128);

    expect(await topics.create(KEY, edge)).toEqual(ok('t1'));

    expect(editing.topics(GROUP)[0]?.title).toBe(edge);
    expect(logger.records).toEqual([]);
  });

  test('название длиннее лимита — порт получает обрезанное по TextTrimmer (127 знаков и …), одна запись warn без текста', async () => {
    const { topics, editing, logger } = setup();

    expect(await topics.create(KEY, 'я'.repeat(200))).toEqual(ok('t1'));

    expect(editing.topics(GROUP)[0]?.title).toBe(`${'я'.repeat(127)}…`);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      source: 'chat-ui',
      meta: { messenger: EDITING.name, operation: 'createTopic' },
    });
    lacks(logger, ['яяя']);
  });

  test('обрезка не раскрывает название в логе', async () => {
    const { topics, logger } = setup();

    await topics.create(KEY, LONG);

    expect(logger.records).toHaveLength(1);
    lacks(logger, ['секрет', KEY, GROUP]);
  });

  test('пустое название — rejected без вызова порта', async () => {
    const { topics, editing } = setup();

    expect(await topics.create(KEY, '')).toEqual(err({ reason: 'rejected' }));

    expect(editing.journal).toEqual([]);
    expect(editing.topics(GROUP)).toEqual([]);
  });

  test.each([
    ['нет handle группы (undefined)', async () => undefined],
    ['пустой handle группы', async () => ''],
  ])('%s — rejected без вызова порта', async (_, handles) => {
    const { topics, editing, logger } = setup({ handles });

    expect(await topics.create(KEY, 'Поток 7')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(editing.journal).toEqual([]);
    lacks(logger, [KEY, 'Поток 7']);
  });

  test('handles бросил — unavailable, не бросок; error с именем ошибки без её текста', async () => {
    class LookupDown extends Error {
      override readonly name = 'LookupDown';
    }
    const { topics, editing, logger } = setup({
      handles: async () => {
        throw new LookupDown(`${KEY} ${GROUP} секрет`);
      },
    });

    expect(await topics.create(KEY, 'Поток 7')).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(editing.journal).toEqual([]);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'error',
      source: 'chat-ui',
      meta: { messenger: EDITING.name, name: 'LookupDown' },
    });
    lacks(logger, ['секрет', KEY, GROUP]);
  });
});

describe('CommunityTopics — rename', () => {
  test('порт получает handle группы, handle темы и название; тема переименована', async () => {
    const { topics, editing, logger } = setup();
    await topics.create(KEY, 'Поток 7');

    expect(await topics.rename(KEY, 't1', 'Поток 7 ✓')).toEqual(ok());

    expect(editing.journal.at(-1)).toEqual({
      op: 'topic',
      operation: 'renameTopic',
      community: GROUP,
      topic: 't1',
      title: 'Поток 7 ✓',
    });
    expect(editing.topics(GROUP)[0]?.title).toBe('Поток 7 ✓');
    expect(logger.records).toEqual([]);
  });

  test('повтор с тем же названием — ok: идемпотентность не требует от вызывающего проверки', async () => {
    const { topics } = setup();
    await topics.create(KEY, 'Поток 7');

    expect(await topics.rename(KEY, 't1', 'Поток 7')).toEqual(ok());
    expect(await topics.rename(KEY, 't1', 'Поток 7')).toEqual(ok());
  });

  test('неизвестная тема — rejected из порта как есть', async () => {
    const { topics } = setup();

    expect(await topics.rename(KEY, 't9', 'Поток 7')).toEqual(
      err({ reason: 'rejected' }),
    );
  });

  test('порт отказал — та же причина', async () => {
    const { topics, editing } = setup();
    await topics.create(KEY, 'Поток 7');
    editing.failNext('unavailable');

    expect(await topics.rename(KEY, 't1', 'Х')).toEqual(
      err({ reason: 'unavailable' }),
    );
    expect(editing.topics(GROUP)[0]?.title).toBe('Поток 7');
  });

  test('название длиннее лимита — обрезано, warn без текста; операция rename в записи', async () => {
    const { topics, editing, logger } = setup();
    await topics.create(KEY, 'Поток 7');

    expect(await topics.rename(KEY, 't1', 'я'.repeat(200))).toEqual(ok());

    expect(editing.topics(GROUP)[0]?.title).toBe(`${'я'.repeat(127)}…`);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      source: 'chat-ui',
      meta: { messenger: EDITING.name, operation: 'renameTopic' },
    });
    lacks(logger, ['яяя']);
  });

  test('пустое название — rejected без вызова порта', async () => {
    const { topics, editing } = setup();
    await topics.create(KEY, 'Поток 7');
    const before = editing.journal.length;

    expect(await topics.rename(KEY, 't1', '')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(editing.journal).toHaveLength(before);
    expect(editing.topics(GROUP)[0]?.title).toBe('Поток 7');
  });

  test('нет handle группы — rejected без вызова порта', async () => {
    const { topics, editing } = setup({ handles: async () => undefined });

    expect(await topics.rename(KEY, 't1', 'Х')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(editing.journal).toEqual([]);
  });
});

describe('CommunityTopics — remove', () => {
  test('порт получает handle группы и handle темы; темы в хранилище нет', async () => {
    const { topics, editing, logger } = setup();
    await topics.create(KEY, 'Поток 7');

    expect(await topics.remove(KEY, 't1')).toEqual(ok());

    expect(editing.journal.at(-1)).toEqual({
      op: 'topic',
      operation: 'deleteTopic',
      community: GROUP,
      topic: 't1',
    });
    expect(editing.topics(GROUP)).toEqual([]);
    expect(logger.records).toEqual([]);
  });

  test('повтор удаления и удаление неизвестной темы — ok: вызывающий повторяет без проверки', async () => {
    const { topics } = setup();
    await topics.create(KEY, 'Поток 7');
    await topics.remove(KEY, 't1');

    expect(await topics.remove(KEY, 't1')).toEqual(ok());
    expect(await topics.remove(KEY, 't9')).toEqual(ok());
  });

  test('порт отказал — та же причина, тема на месте', async () => {
    const { topics, editing } = setup();
    await topics.create(KEY, 'Поток 7');
    editing.failNext('blocked');

    expect(await topics.remove(KEY, 't1')).toEqual(err({ reason: 'blocked' }));
    expect(editing.topics(GROUP)).toHaveLength(1);
  });

  test('нет handle группы — rejected без вызова порта', async () => {
    const { topics, editing } = setup({ handles: async () => undefined });

    expect(await topics.remove(KEY, 't1')).toEqual(err({ reason: 'rejected' }));

    expect(editing.journal).toEqual([]);
  });
});

describe('CommunityTopics — мессенджер не умеет темы (дефект сборки виден)', () => {
  const CALLS = [
    ['create', (topics: CommunityTopics) => topics.create(KEY, 'Х')],
    ['rename', (topics: CommunityTopics) => topics.rename(KEY, 't1', 'Х')],
    ['remove', (topics: CommunityTopics) => topics.remove(KEY, 't1')],
  ] as const;

  test.each(CALLS)(
    '%s без community.topic в возможностях — rejected без вызова порта, при первом вызове запись лога без данных',
    async (_, call) => {
      const messenger = new MemoryMessenger({ capabilities: withoutTopic() });
      const { topics, logger } = setup({ messenger });

      expect(await call(topics)).toEqual(err({ reason: 'rejected' }));

      expect(messenger.journal).toEqual([]);
      expect(logger.records).toHaveLength(1);
      expect(logger.records[0]?.source).toBe('chat-ui');
      lacks(logger, [KEY, GROUP]);
    },
  );

  test.each(CALLS)(
    '%s у мессенджера без порта сообщества (windowed) — rejected без вызова, запись лога без данных',
    async (_, call) => {
      const messenger = MemoryMessenger.windowed(() => 0);
      const { topics, logger } = setup({ messenger });

      expect(await call(topics)).toEqual(err({ reason: 'rejected' }));

      expect(messenger.journal).toEqual([]);
      expect(logger.records).toHaveLength(1);
      lacks(logger, [KEY, GROUP]);
    },
  );
});

describe('CommunityTopics — порт сообщества бросил', () => {
  class PortDown extends Error {
    override readonly name = 'PortDown';
  }

  test.each([
    [
      'create',
      'createTopic',
      (topics: CommunityTopics) => topics.create(KEY, 'Х'),
    ],
    [
      'rename',
      'renameTopic',
      (topics: CommunityTopics) => topics.rename(KEY, 't1', 'Х'),
    ],
    [
      'remove',
      'deleteTopic',
      (topics: CommunityTopics) => topics.remove(KEY, 't1'),
    ],
  ] as const)(
    '%s — unavailable, не бросок; error с операцией и именем ошибки, без её текста',
    async (_, operation, call) => {
      const messenger = breaking(
        new PortDown(`${GROUP} секрет`),
        'createTopic',
        'renameTopic',
        'deleteTopic',
      );
      const { topics, logger } = setup({ messenger });

      expect(await call(topics)).toEqual(err({ reason: 'unavailable' }));

      expect(logger.records).toHaveLength(1);
      expect(logger.records[0]).toMatchObject({
        level: 'error',
        source: 'chat-ui',
        meta: { messenger: EDITING.name, operation, name: 'PortDown' },
      });
      lacks(logger, ['секрет', GROUP, KEY]);
    },
  );
});

describe('CommunityTopics — лог без данных (ERR-07)', () => {
  test('по всем путям: ни ключа, ни handle группы или темы, ни названия', async () => {
    const { topics, editing, logger } = setup();

    await topics.create(KEY, LONG);
    await topics.rename(KEY, 't1', LONG);
    editing.failNext('blocked');
    await topics.remove(KEY, 't1');
    await topics.remove(KEY, 't1');
    await topics.create(testUuid(10), 'Чужое-сообщество-название');
    await topics.create(KEY, '');

    expect(logger.records.length).toBeGreaterThanOrEqual(2);
    expect(logger.records.every((record) => record.source === 'chat-ui')).toBe(
      true,
    );
    lacks(logger, [
      KEY,
      testUuid(10),
      GROUP,
      't1',
      'секрет',
      'Чужое-сообщество-название',
    ]);
  });
});
