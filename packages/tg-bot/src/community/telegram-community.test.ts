import { describe, expect, test } from 'bun:test';
import { err, ok } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import type { FormattedText, Message } from 'dmg-ui/chat-ui';
import { TextBuilder } from 'dmg-ui/chat-ui';
import { MemoryBotApi } from '../../testing';
import type {
  BotApiResult,
  CreateForumTopicParams,
} from '../bot-api/bot-api.types';
import { TelegramMessenger } from '../messenger/telegram-messenger';

// Операции группы Telegram — порт сообщества мессенджера на
// подставном порту Bot API. `exclude` = `banChatMember` на 5 минут
// (`until_date` — страховка от вечного бана, срок проверен) и `unbanChatMember` с
// `only_if_banned`; `approve` = `approveChatJoinRequest`; `invite` не
// объявлена — отказ без вызова. Handle группы — отрицательное каноническое
// целое, участник — положительное, иначе отказ без вызова API. Недоставка —
// значение, не бросок (ERR-01); лог без id группы и участника (ERR-07).
// Часы — `now` мессенджера (мс): тест без таймеров (TST-04).
// `decline` — `declineChatJoinRequest` по образцу `approve` (D-UI-141).
// Темы (D-UI-140): `createForumTopic` / `editForumTopic` / `deleteForumTopic` и
// `sendMessage` с `message_thread_id`; handle темы — каноническое целое > 0,
// General (`'1'`) не удаляется и не переименовывается; идемпотентность:
// удаление уже удалённой темы и повтор названия — `ok`.

const GROUP = '-1004001234567';
const MEMBER = '7350001234';
const NOW = 1_700_000_000_000;
const UNTIL = 1_700_000_300;
const MIGRATED_TO = -1009990001111;

/** Мессенджер с часами теста на подставном порту. */
const setup = () => {
  const api = new MemoryBotApi();
  const logger = new MemoryLogger();
  const messenger = new TelegramMessenger({ api, logger, now: () => NOW });
  return { api, logger, community: messenger.community, messenger };
};

const methods = (api: MemoryBotApi) => api.journal.map((call) => call.method);

const warns = (logger: MemoryLogger) =>
  logger.records.filter((record) => record.level === 'warn');

const errors = (logger: MemoryLogger) =>
  logger.records.filter((record) => record.level === 'error');

/** Ни одна запись лога не содержит значения. */
const lacks = (logger: MemoryLogger, values: readonly string[]) => {
  const json = JSON.stringify(logger.records);
  for (const value of values) expect(json).not.toContain(value);
};

const BAN = { chat_id: Number(GROUP), user_id: Number(MEMBER) };

describe('TelegramCommunity — exclude', () => {
  test('ban на 300 с от часов теста, затем unban только если забанен; итог ok, записей лога нет', async () => {
    const { api, logger, community } = setup();

    expect(await community.exclude(GROUP, MEMBER)).toEqual(ok());

    expect(api.journal).toEqual([
      {
        method: 'banChatMember',
        params: { ...BAN, until_date: UNTIL },
      },
      {
        method: 'unbanChatMember',
        params: { ...BAN, only_if_banned: true },
      },
    ]);
    expect(logger.records).toEqual([]);
  });

  test('chat_id и user_id — числа, а не строки: строку Bot API понял бы как имя канала', async () => {
    const { api, community } = setup();

    await community.exclude(GROUP, MEMBER);

    for (const call of api.journal) {
      expect(typeof (call.params as { chat_id: unknown }).chat_id).toBe(
        'number',
      );
      expect(typeof (call.params as { user_id: unknown }).user_id).toBe(
        'number',
      );
    }
  });

  test('без заданных часов until_date — текущее время плюс 300 с', async () => {
    const api = new MemoryBotApi();
    const community = new TelegramMessenger({
      api,
      logger: new MemoryLogger(),
    }).community;
    const before = Math.floor(Date.now() / 1000);

    await community.exclude(GROUP, MEMBER);

    const after = Math.floor(Date.now() / 1000);
    const ban = api.journal[0];
    if (ban?.method !== 'banChatMember') throw new Error('нужен ban');
    expect(ban.params.until_date).toBeGreaterThanOrEqual(before + 300);
    expect(ban.params.until_date).toBeLessThanOrEqual(after + 300);
  });

  test.each([
    ['NaN', () => Number.NaN],
    ['секунды вместо миллисекунд', () => Date.now() / 1000],
  ] as const)(
    'часы неверны (%s) — rejected, ban не вызван, error без данных: вечного бана не будет',
    async (_name, now) => {
      const api = new MemoryBotApi();
      const logger = new MemoryLogger();
      const { community } = new TelegramMessenger({ api, logger, now });

      expect(await community.exclude(GROUP, MEMBER)).toEqual(
        err({ reason: 'rejected' }),
      );

      expect(api.journal).toEqual([]);
      expect(errors(logger)).toHaveLength(1);
      expect(errors(logger)[0]?.meta).toMatchObject({ operation: 'exclude' });
      lacks(logger, [GROUP, MEMBER]);
    },
  );

  test('ban отказал (403) — blocked: unban не вызван, warn с методом и кодом', async () => {
    const { api, logger, community } = setup();
    api.failOn('banChatMember', {
      error_code: 403,
      description: 'Forbidden: x',
    });

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'blocked' }),
    );

    expect(methods(api)).toEqual(['banChatMember']);
    expect(warns(logger)).toHaveLength(1);
    expect(warns(logger)[0]).toMatchObject({
      source: 'tg-bot',
      meta: { operation: 'exclude', method: 'banChatMember', error_code: 403 },
    });
    lacks(logger, [GROUP, MEMBER]);
  });

  test('ban прошёл, unban отказал (400) — недоставка rejected и warn с методом unbanChatMember', async () => {
    const { api, logger, community } = setup();
    api.failOn('unbanChatMember', {
      error_code: 400,
      description: 'Bad Request: x',
    });

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(methods(api)).toEqual(['banChatMember', 'unbanChatMember']);
    expect(warns(logger)).toHaveLength(1);
    expect(warns(logger)[0]?.meta).toMatchObject({
      operation: 'exclude',
      method: 'unbanChatMember',
      error_code: 400,
    });
    lacks(logger, [GROUP, MEMBER]);
  });

  test('повторный вызов после отказа unban шлёт оба метода заново: ban повторно безвреден', async () => {
    const { api, community } = setup();
    api.failOn('unbanChatMember', { error_code: 400, description: 'x' });

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(await community.exclude(GROUP, MEMBER)).toEqual(ok());

    expect(methods(api)).toEqual([
      'banChatMember',
      'unbanChatMember',
      'banChatMember',
      'unbanChatMember',
    ]);
  });

  test('ban бросил — unavailable, unban не вызван, error с операцией, методом и именем ошибки без текста', async () => {
    const { api, logger, community } = setup();
    api.throwNext(new TypeError(`сеть ${MEMBER}`));

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(methods(api)).toEqual(['banChatMember']);
    expect(errors(logger)).toHaveLength(1);
    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'exclude',
      method: 'banChatMember',
      name: 'TypeError',
    });
    lacks(logger, [GROUP, MEMBER]);
  });

  test('unban бросил — unavailable, error с методом unbanChatMember', async () => {
    class UnbanBreaks extends MemoryBotApi {
      override async unbanChatMember(): Promise<never> {
        throw new RangeError(`сеть ${MEMBER}`);
      }
    }
    const logger = new MemoryLogger();
    const api = new UnbanBreaks();
    const { community } = new TelegramMessenger({
      api,
      logger,
      now: () => NOW,
    });

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(methods(api)).toEqual(['banChatMember']);
    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'exclude',
      method: 'unbanChatMember',
      name: 'RangeError',
    });
    lacks(logger, [GROUP, MEMBER]);
  });
});

describe('TelegramCommunity — approve', () => {
  test('approveChatJoinRequest с chat_id и user_id числами; итог ok, записей нет', async () => {
    const { api, logger, community } = setup();

    expect(await community.approve(GROUP, MEMBER)).toEqual(ok());

    expect(api.journal).toEqual([
      { method: 'approveChatJoinRequest', params: BAN },
    ]);
    expect(logger.records).toEqual([]);
  });

  test('отказ 403 — blocked, warn с операцией approve и методом', async () => {
    const { api, logger, community } = setup();
    api.failOn('approveChatJoinRequest', {
      error_code: 403,
      description: 'Forbidden: x',
    });

    expect(await community.approve(GROUP, MEMBER)).toEqual(
      err({ reason: 'blocked' }),
    );

    expect(warns(logger)[0]?.meta).toMatchObject({
      operation: 'approve',
      method: 'approveChatJoinRequest',
      error_code: 403,
    });
    lacks(logger, [GROUP, MEMBER]);
  });

  test('бросок порта — unavailable, error с именем ошибки', async () => {
    const { api, logger, community } = setup();
    api.throwNext(new TypeError('сеть'));

    expect(await community.approve(GROUP, MEMBER)).toEqual(
      err({ reason: 'unavailable' }),
    );
    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'approve',
      name: 'TypeError',
    });
  });
});

describe('TelegramCommunity — decline', () => {
  test('declineChatJoinRequest с chat_id и user_id числами; итог ok, записей нет', async () => {
    const { api, logger, community } = setup();

    expect(await community.decline(GROUP, MEMBER)).toEqual(ok());

    expect(api.journal).toEqual([
      { method: 'declineChatJoinRequest', params: BAN },
    ]);
    expect(logger.records).toEqual([]);
  });

  test.each([
    [403, 'blocked'],
    [400, 'rejected'],
    [429, 'unavailable'],
    [502, 'unavailable'],
  ] as const)(
    'отказ %i — %s, warn с операцией decline и методом, без id',
    async (code, reason) => {
      const { api, logger, community } = setup();
      api.failOn('declineChatJoinRequest', {
        error_code: code,
        description: 'Bad Request: x',
      });

      expect(await community.decline(GROUP, MEMBER)).toEqual(err({ reason }));

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({
        operation: 'decline',
        method: 'declineChatJoinRequest',
        error_code: code,
      });
      lacks(logger, [GROUP, MEMBER]);
    },
  );

  test('группа и участник не по формату (положительная группа, отрицательный участник, пустые) — rejected, порт не вызван, error без значения: проверка общая с approve', async () => {
    const { api, logger, community } = setup();

    for (const [group, member] of [
      ['42', MEMBER],
      [GROUP, '-5'],
      ['', MEMBER],
      [GROUP, ''],
    ] as const) {
      expect(await community.decline(group, member)).toEqual(
        err({ reason: 'rejected' }),
      );
    }

    expect(api.journal).toEqual([]);
    expect(errors(logger)).toHaveLength(4);
    expect(errors(logger)[0]?.meta).toMatchObject({ operation: 'decline' });
    lacks(logger, [GROUP, MEMBER]);
  });

  test('граничные допустимые — группа «-1», участник «1» — уходят в порт', async () => {
    const { api, community } = setup();

    expect(await community.decline('-1', '1')).toEqual(ok());

    expect(api.journal).toEqual([
      { method: 'declineChatJoinRequest', params: { chat_id: -1, user_id: 1 } },
    ]);
  });

  test('заявка уже обработана (400 USER_ALREADY_PARTICIPANT) — rejected, особого случая нет', async () => {
    const { api, community } = setup();
    api.failOn('declineChatJoinRequest', {
      error_code: 400,
      description: 'Bad Request: USER_ALREADY_PARTICIPANT',
    });

    expect(await community.decline(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );
  });

  test('бросок порта — unavailable, error с операцией decline и именем ошибки без текста', async () => {
    const { api, logger, community } = setup();
    api.throwNext(new TypeError(`сеть ${MEMBER}`));

    expect(await community.decline(GROUP, MEMBER)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'decline',
      method: 'declineChatJoinRequest',
      name: 'TypeError',
    });
    lacks(logger, [GROUP, MEMBER]);
  });
});

describe('TelegramCommunity — invite', () => {
  test('invite не объявлена: rejected, порт не вызван, error без данных', async () => {
    const { api, logger, community } = setup();

    expect(await community.invite(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
    expect(errors(logger)).toHaveLength(1);
    expect(errors(logger)[0]).toMatchObject({
      source: 'tg-bot',
      meta: { operation: 'invite' },
    });
    lacks(logger, [GROUP, MEMBER]);
  });
});

describe('TelegramCommunity — handle группы и участника', () => {
  const BAD_GROUPS = [
    ['положительный (личный чат)', '42'],
    ['личный peer участника', MEMBER],
    ['@name', '@school_group'],
    ['«-0»', '-0'],
    ['«-1.5»', '-1.5'],
    ['пустой', ''],
    ['только минус', '-'],
    ['ноль', '0'],
    ['ведущий ноль', '-01004001234567'],
    ['экспонента', '-1e12'],
    ['с пробелом', ' -1004001234567'],
    ['небезопасное целое', '-9007199254740993'],
  ] as const;
  const BAD_MEMBERS = [
    ['ноль', '0'],
    ['отрицательный', '-5'],
    ['идентификатор группы', GROUP],
    ['ведущий ноль', '07350001234'],
    ['дробный', '1.5'],
    ['пустой', ''],
    ['@name', '@human'],
    ['экспонента', '1e3'],
    ['небезопасное целое', '9007199254740993'],
    ['с пробелом', '7350001234 '],
  ] as const;

  for (const operation of ['exclude', 'approve'] as const) {
    for (const [name, group] of BAD_GROUPS) {
      test(`${operation}: группа — ${name} — rejected, порт не вызван, error без значения`, async () => {
        const { api, logger, community } = setup();

        expect(await community[operation](group, MEMBER)).toEqual(
          err({ reason: 'rejected' }),
        );

        expect(api.journal).toEqual([]);
        expect(errors(logger)).toHaveLength(1);
        expect(errors(logger)[0]?.meta).toMatchObject({ operation });
        lacks(logger, [MEMBER, ...(group.length > 3 ? [group] : [])]);
      });
    }

    for (const [name, member] of BAD_MEMBERS) {
      test(`${operation}: участник — ${name} — rejected, порт не вызван, error без значения`, async () => {
        const { api, logger, community } = setup();

        expect(await community[operation](GROUP, member)).toEqual(
          err({ reason: 'rejected' }),
        );

        expect(api.journal).toEqual([]);
        expect(errors(logger)).toHaveLength(1);
        expect(errors(logger)[0]?.meta).toMatchObject({ operation });
        lacks(logger, [GROUP, ...(member.length > 3 ? [member] : [])]);
      });
    }

    test(`${operation}: граничные допустимые — группа «-1», участник «1» и крупные безопасные целые — уходят в порт`, async () => {
      const { api, community } = setup();

      expect(await community[operation]('-1', '1')).toEqual(ok());
      expect(
        await community[operation]('-9007199254740991', '9007199254740991'),
      ).toEqual(ok());

      expect(api.journal).toHaveLength(operation === 'exclude' ? 4 : 2);
    });
  }

  test('ban не вызван ни при плохой группе, ни при плохом участнике: вечный бан по неверному адресу невозможен', async () => {
    const { api, community } = setup();

    await community.exclude('42', MEMBER);
    await community.exclude(GROUP, '-7');

    expect(api.journal).toEqual([]);
  });
});

describe('TelegramCommunity — группа стала супергруппой (С2-A)', () => {
  const MIGRATED = {
    error_code: 400,
    description: 'Bad Request: group chat was upgraded to a supergroup chat',
    parameters: { migrate_to_chat_id: MIGRATED_TO },
  };

  test('exclude: отказ с migrate_to_chat_id — rejected, unban не вызван, warn «перенесена» без id', async () => {
    const { api, logger, community } = setup();
    api.failOn('banChatMember', MIGRATED);

    expect(await community.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(methods(api)).toEqual(['banChatMember']);
    expect(warns(logger)).toHaveLength(1);
    expect(warns(logger)[0]?.message).toContain('перенесена');
    lacks(logger, [GROUP, MEMBER, String(MIGRATED_TO), '1009990001111']);
  });

  test('approve: отказ с migrate_to_chat_id — rejected и тот же warn', async () => {
    const { api, logger, community } = setup();
    api.failOn('approveChatJoinRequest', MIGRATED);

    expect(await community.approve(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(
      warns(logger).some((record) => record.message.includes('перенесена')),
    ).toBe(true);
    lacks(logger, [GROUP, MEMBER, '1009990001111']);
  });
});

describe('TelegramCommunity — decline: группа стала супергруппой', () => {
  test('отказ с migrate_to_chat_id — rejected и warn «перенесена» без id', async () => {
    const { api, logger, community } = setup();
    api.failOn('declineChatJoinRequest', {
      error_code: 400,
      description: 'Bad Request: group chat was upgraded to a supergroup chat',
      parameters: { migrate_to_chat_id: MIGRATED_TO },
    });

    expect(await community.decline(GROUP, MEMBER)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(
      warns(logger).some((record) => record.message.includes('перенесена')),
    ).toBe(true);
    lacks(logger, [GROUP, MEMBER, '1009990001111']);
  });
});

describe('TelegramCommunity — лог без данных', () => {
  test('по всем путям: ни id группы, ни id участника, ни id апдейта, ни текста броска (ERR-07)', async () => {
    const { api, logger, community } = setup();

    await community.exclude(GROUP, MEMBER);
    api.failOn('banChatMember', { error_code: 403, description: 'Forbidden' });
    await community.exclude(GROUP, MEMBER);
    api.failOn('unbanChatMember', { error_code: 400, description: 'Bad' });
    await community.exclude(GROUP, MEMBER);
    api.throwNext(new TypeError(`секрет ${MEMBER} ${GROUP}`));
    await community.exclude(GROUP, MEMBER);
    api.failOn('approveChatJoinRequest', {
      error_code: 429,
      description: 'Too Many Requests',
    });
    await community.approve(GROUP, MEMBER);
    api.throwNext(new TypeError(`секрет ${MEMBER}`));
    await community.approve(GROUP, MEMBER);
    api.failOn('declineChatJoinRequest', {
      error_code: 403,
      description: 'Forbidden',
    });
    await community.decline(GROUP, MEMBER);
    await community.invite(GROUP, MEMBER);
    await community.exclude('42', MEMBER);
    await community.approve(GROUP, '-5');
    await community.decline('42', MEMBER);

    expect(logger.records.length).toBeGreaterThanOrEqual(10);
    expect(logger.records.every((record) => record.source === 'tg-bot')).toBe(
      true,
    );
    lacks(logger, [GROUP, MEMBER, 'секрет', '1004001234567']);
  });
});

// Темы форума (D-UI-140). Тема создаётся в группе-форуме, её handle — `message_thread_id`
// десятичной строкой; операции над темой идут в чат группы с этим номером.

const TITLE = 'Поток 7';
const SECRET_TITLE = 'секретное-название-потока';
const CHAT = Number(GROUP);

/** Handle темы Telegram (D-UI-140): группа и номер через двоеточие. */
const TOPIC = `${GROUP}:2`;
const GENERAL = `${GROUP}:1`;
const FOREIGN = `${MIGRATED_TO}:2`;

const message = (text: string | FormattedText): Message => ({
  kind: 'text',
  text: typeof text === 'string' ? TextBuilder.of(text) : text,
  options: [],
});

/** Порт, у которого `createForumTopic` отвечает `ok` с заданным `result`: транспорту пакет не верит. */
class BadTopicResult extends MemoryBotApi {
  constructor(private readonly result: unknown) {
    super();
  }

  override async createForumTopic(
    params: CreateForumTopicParams,
  ): Promise<BotApiResult<unknown>> {
    this.journal.push({ method: 'createForumTopic', params });
    return { ok: true, result: this.result };
  }
}

/** Мессенджер на подставном порту, в группе которого уже есть тема; её handle — в `topic`. */
const withTopic = async () => {
  const world = setup();
  const created = await world.community.createTopic(GROUP, TITLE);
  if (!created.ok) throw new Error('тема не создана');
  world.api.journal.length = 0;
  return { ...world, topic: created.value };
};

describe('TelegramCommunity — createTopic', () => {
  test('createForumTopic с chat_id числом и названием; handle — `<chat_id>:<message_thread_id>` (номер темы уникален только в группе); записей лога нет', async () => {
    const { api, logger, community } = setup();

    expect(await community.createTopic(GROUP, TITLE)).toEqual(ok(TOPIC));
    expect(await community.createTopic(GROUP, 'Поток 8')).toEqual(
      ok(`${GROUP}:3`),
    );

    expect(api.journal).toEqual([
      { method: 'createForumTopic', params: { chat_id: CHAT, name: TITLE } },
      {
        method: 'createForumTopic',
        params: { chat_id: CHAT, name: 'Поток 8' },
      },
    ]);
    const [first] = api.journal;
    if (first?.method !== 'createForumTopic')
      throw new Error('нужен createForumTopic');
    expect(typeof first.params.chat_id).toBe('number');
    expect(logger.records).toEqual([]);
  });

  test.each([
    ['положительный (личный чат)', '42'],
    ['@name', '@school_group'],
    ['пустой', ''],
  ] as const)(
    'группа — %s — rejected, порт не вызван, error без значения (разбор общий с exclude, здесь по одному примеру)',
    async (_, group) => {
      const { api, logger, community } = setup();

      expect(await community.createTopic(group, SECRET_TITLE)).toEqual(
        err({ reason: 'rejected' }),
      );

      expect(api.journal).toEqual([]);
      expect(errors(logger)).toHaveLength(1);
      expect(errors(logger)[0]?.meta).toMatchObject({
        operation: 'createTopic',
      });
      lacks(logger, [SECRET_TITLE, ...(group.length > 3 ? [group] : [])]);
    },
  );

  test.each([
    [403, 'blocked'],
    [400, 'rejected'],
    [429, 'unavailable'],
    [502, 'unavailable'],
  ] as const)(
    'отказ %i — %s, warn с операцией createTopic и методом, без id и названия',
    async (code, reason) => {
      const { api, logger, community } = setup();
      api.failOn('createForumTopic', {
        error_code: code,
        description: 'Bad Request: the chat is not a forum',
      });

      expect(await community.createTopic(GROUP, SECRET_TITLE)).toEqual(
        err({ reason }),
      );

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({
        operation: 'createTopic',
        method: 'createForumTopic',
        error_code: code,
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('бросок порта — unavailable, error с операцией и именем ошибки без текста', async () => {
    const { api, logger, community } = setup();
    api.throwNext(new TypeError(`сеть ${GROUP} ${SECRET_TITLE}`));

    expect(await community.createTopic(GROUP, SECRET_TITLE)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'createTopic',
      method: 'createForumTopic',
      name: 'TypeError',
    });
    lacks(logger, [GROUP, SECRET_TITLE]);
  });

  test.each([
    ['true вместо объекта', true],
    ['null', null],
    ['пустой объект', {}],
    ['номера нет', { name: TITLE }],
    ['номер 0', { message_thread_id: 0 }],
    ['номер 1 — General', { message_thread_id: 1 }],
    ['номер отрицательный', { message_thread_id: -3 }],
    ['номер дробный', { message_thread_id: 1.5 }],
    ['номер строкой', { message_thread_id: '5' }],
    ['номер небезопасный', { message_thread_id: Number.MAX_SAFE_INTEGER + 2 }],
  ])(
    'result не по форме (%s) — unavailable, error «ответ не по схеме» с методом и операцией, без значения',
    async (_, result) => {
      const api = new BadTopicResult(result);
      const logger = new MemoryLogger();
      const { community } = new TelegramMessenger({ api, logger });

      expect(await community.createTopic(GROUP, SECRET_TITLE)).toEqual(
        err({ reason: 'unavailable' }),
      );

      expect(errors(logger)).toHaveLength(1);
      expect(errors(logger)[0]?.meta).toMatchObject({
        operation: 'createTopic',
        method: 'createForumTopic',
        reason: 'result',
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('result с лишними полями (ForumTopic Telegram) принят: handle — группа и номер', async () => {
    const api = new BadTopicResult({
      message_thread_id: 7,
      name: TITLE,
      icon_color: 7322096,
    });
    const { community } = new TelegramMessenger({
      api,
      logger: new MemoryLogger(),
    });

    expect(await community.createTopic(GROUP, TITLE)).toEqual(ok(`${GROUP}:7`));
  });
});

describe('TelegramCommunity — renameTopic', () => {
  test('editForumTopic с chat_id и message_thread_id числами и новым названием; ok, записей лога нет', async () => {
    const { api, logger, community, topic } = await withTopic();

    expect(await community.renameTopic(GROUP, topic, 'Поток 7 ✓')).toEqual(
      ok(),
    );

    expect(api.journal).toEqual([
      {
        method: 'editForumTopic',
        params: { chat_id: CHAT, message_thread_id: 2, name: 'Поток 7 ✓' },
      },
    ]);
    const [edit] = api.journal;
    if (edit?.method !== 'editForumTopic')
      throw new Error('нужен editForumTopic');
    expect(typeof edit.params.message_thread_id).toBe('number');
    expect(logger.records).toEqual([]);
  });

  test('General («<группа>:1») не переименовывается: rejected, порт не вызван, error без значения', async () => {
    const { api, logger, community } = setup();

    expect(await community.renameTopic(GROUP, GENERAL, SECRET_TITLE)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
    expect(errors(logger)).toHaveLength(1);
    expect(errors(logger)[0]?.meta).toMatchObject({ operation: 'renameTopic' });
    lacks(logger, [GROUP, SECRET_TITLE]);
  });

  test.each([
    ['ноль', '0'],
    ['отрицательный', '-2'],
    ['не число', 'abc'],
    ['пустой', ''],
    ['ведущий ноль', '02'],
    ['без группы', '2'],
    ['номер 0', `${GROUP}:0`],
    ['номер отрицательный', `${GROUP}:-2`],
    ['номер с ведущим нулём', `${GROUP}:02`],
    ['лишний разделитель', `${GROUP}:2:3`],
    ['группа не целое', `${GROUP}:abc`],
    ['дробный', '1.5'],
    ['экспонента', '1e3'],
    ['с пробелом', ' 2'],
    ['небезопасное целое', '9007199254740993'],
  ] as const)(
    'handle темы — %s — rejected, порт не вызван, error без значения',
    async (_, topic) => {
      const { api, logger, community } = setup();

      expect(await community.renameTopic(GROUP, topic, SECRET_TITLE)).toEqual(
        err({ reason: 'rejected' }),
      );

      expect(api.journal).toEqual([]);
      expect(errors(logger)).toHaveLength(1);
      expect(errors(logger)[0]?.meta).toMatchObject({
        operation: 'renameTopic',
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('группа не по формату — rejected, порт не вызван', async () => {
    const { api, community } = setup();

    expect(await community.renameTopic('42', TOPIC, TITLE)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(await community.renameTopic(MEMBER, TOPIC, TITLE)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
  });

  test('handle темы из чужой группы — rejected без вызова API и error без значений: номер темы уникален только в группе', async () => {
    const { api, logger, community } = setup();

    expect(await community.renameTopic(GROUP, FOREIGN, SECRET_TITLE)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(await community.deleteTopic(GROUP, FOREIGN)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(
      await community.writeTopic(GROUP, FOREIGN, message(SECRET_TITLE)),
    ).toEqual(err({ reason: 'rejected' }));

    expect(api.journal).toEqual([]);
    expect(errors(logger)).toHaveLength(3);
    for (const record of errors(logger))
      expect(record.meta).toMatchObject({ reason: 'group' });
    lacks(logger, [GROUP, String(MIGRATED_TO), SECRET_TITLE]);
  });

  test.each([
    'Bad Request: TOPIC_NOT_MODIFIED',
    'bad request: topic_not_modified',
  ])(
    '400 «%s» — ok: повтор с тем же названием идемпотентен, ошибки в логе нет',
    async (description) => {
      const { api, logger, community, topic } = await withTopic();
      api.failOn('editForumTopic', { error_code: 400, description });

      expect(await community.renameTopic(GROUP, topic, TITLE)).toEqual(ok());

      expect(errors(logger)).toEqual([]);
      lacks(logger, [GROUP, TITLE]);
    },
  );

  test('повтор с тем же названием на подставном порту (он отвечает TOPIC_NOT_MODIFIED) — ok', async () => {
    const { api, community, topic } = await withTopic();

    expect(await community.renameTopic(GROUP, topic, TITLE)).toEqual(ok());
    expect(methods(api)).toEqual(['editForumTopic']);
  });

  test('«TOPIC_NOT_MODIFIED» не при 400 — отказ по общей таблице (403 — blocked)', async () => {
    const { api, community, topic } = await withTopic();
    api.failOn('editForumTopic', {
      error_code: 403,
      description: 'Forbidden: TOPIC_NOT_MODIFIED',
    });

    expect(await community.renameTopic(GROUP, topic, TITLE)).toEqual(
      err({ reason: 'blocked' }),
    );
  });

  test('тема не найдена (400 thread not found) — rejected и warn: у переименования такой идемпотентности нет', async () => {
    const { api, logger, community } = setup();
    api.failOn('editForumTopic', {
      error_code: 400,
      description: 'Bad Request: message thread not found',
    });

    expect(await community.renameTopic(GROUP, `${GROUP}:9`, TITLE)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(methods(api)).toEqual(['editForumTopic']);
    expect(warns(logger)).toHaveLength(1);
  });

  test.each([
    [403, 'blocked'],
    [400, 'rejected'],
    [429, 'unavailable'],
    [502, 'unavailable'],
  ] as const)(
    'отказ %i — %s, warn с операцией renameTopic и методом, без id и названия',
    async (code, reason) => {
      const { api, logger, community, topic } = await withTopic();
      api.failOn('editForumTopic', {
        error_code: code,
        description: 'Bad Request: not enough rights to manage topics',
      });

      expect(await community.renameTopic(GROUP, topic, SECRET_TITLE)).toEqual(
        err({ reason }),
      );

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({
        operation: 'renameTopic',
        method: 'editForumTopic',
        error_code: code,
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('бросок порта — unavailable, error с операцией и именем ошибки без текста', async () => {
    const { api, logger, community, topic } = await withTopic();
    api.throwNext(new TypeError(`сеть ${GROUP}`));

    expect(await community.renameTopic(GROUP, topic, SECRET_TITLE)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'renameTopic',
      method: 'editForumTopic',
      name: 'TypeError',
    });
    lacks(logger, [GROUP, SECRET_TITLE]);
  });
});

describe('TelegramCommunity — deleteTopic', () => {
  test('deleteForumTopic с chat_id и message_thread_id числами; ok, записей лога нет', async () => {
    const { api, logger, community, topic } = await withTopic();

    expect(await community.deleteTopic(GROUP, topic)).toEqual(ok());

    expect(api.journal).toEqual([
      {
        method: 'deleteForumTopic',
        params: { chat_id: CHAT, message_thread_id: 2 },
      },
    ]);
    expect(logger.records).toEqual([]);
  });

  test('General («<группа>:1») не удаляется: rejected, порт не вызван, error без значения', async () => {
    const { api, logger, community } = setup();

    expect(await community.deleteTopic(GROUP, GENERAL)).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
    expect(errors(logger)).toHaveLength(1);
    expect(errors(logger)[0]?.meta).toMatchObject({ operation: 'deleteTopic' });
    lacks(logger, [GROUP]);
  });

  test.each([
    ['ноль', '0'],
    ['не число', 'abc'],
    ['небезопасное целое', '9007199254740993'],
  ] as const)(
    'handle темы — %s — rejected, порт не вызван (разбор общий с renameTopic)',
    async (_, topic) => {
      const { api, community } = setup();

      expect(await community.deleteTopic(GROUP, topic)).toEqual(
        err({ reason: 'rejected' }),
      );

      expect(api.journal).toEqual([]);
    },
  );

  test('группа не по формату — rejected, порт не вызван', async () => {
    const { api, community } = setup();

    expect(await community.deleteTopic('42', '2')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
  });

  test.each([
    'Bad Request: message thread not found',
    'Bad Request: TOPIC_ID_INVALID',
    'BAD REQUEST: MESSAGE THREAD NOT FOUND',
    'bad request: topic_id_invalid',
  ])(
    '400 «%s» — ok: тема уже удалена, повтор безопасен; записей лога нет — это не «Bot API отказал»',
    async (description) => {
      const { api, logger, community, topic } = await withTopic();
      api.failOn('deleteForumTopic', { error_code: 400, description });

      expect(await community.deleteTopic(GROUP, topic)).toEqual(ok());

      expect(logger.records).toEqual([]);
      lacks(logger, [GROUP]);
    },
  );

  test('повторное удаление на подставном порту (он отвечает «thread not found») — ok', async () => {
    const { api, community, topic } = await withTopic();

    expect(await community.deleteTopic(GROUP, topic)).toEqual(ok());
    expect(await community.deleteTopic(GROUP, topic)).toEqual(ok());
    expect(methods(api)).toEqual(['deleteForumTopic', 'deleteForumTopic']);
  });

  test.each([
    [403, 'blocked'],
    [502, 'unavailable'],
    [429, 'unavailable'],
  ] as const)(
    '«thread not found» при %i — это не «уже удалена»: %s',
    async (code, reason) => {
      const { api, community, topic } = await withTopic();
      api.failOn('deleteForumTopic', {
        error_code: code,
        description: 'Bad Request: message thread not found',
      });

      expect(await community.deleteTopic(GROUP, topic)).toEqual(
        err({ reason }),
      );
    },
  );

  test.each([
    [400, 'rejected', 'Bad Request: not enough rights to delete a topic'],
    [403, 'blocked', 'Forbidden: bot was kicked from the supergroup chat'],
    [429, 'unavailable', 'Too Many Requests: retry after 5'],
    [502, 'unavailable', 'Bad Gateway'],
  ] as const)(
    'отказ %i — %s, warn с операцией deleteTopic и методом, без id',
    async (code, reason, description) => {
      const { api, logger, community, topic } = await withTopic();
      api.failOn('deleteForumTopic', { error_code: code, description });

      expect(await community.deleteTopic(GROUP, topic)).toEqual(
        err({ reason }),
      );

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({
        operation: 'deleteTopic',
        method: 'deleteForumTopic',
        error_code: code,
      });
      lacks(logger, [GROUP]);
    },
  );

  test('бросок порта — unavailable, error с операцией и именем ошибки без текста', async () => {
    const { api, logger, community, topic } = await withTopic();
    api.throwNext(new TypeError(`сеть ${GROUP}`));

    expect(await community.deleteTopic(GROUP, topic)).toEqual(
      err({ reason: 'unavailable' }),
    );

    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'deleteTopic',
      method: 'deleteForumTopic',
      name: 'TypeError',
    });
    lacks(logger, [GROUP]);
  });
});

describe('TelegramCommunity — writeTopic', () => {
  test('sendMessage в чат группы с message_thread_id числом: текст, предпросмотр ссылок выключен, клавиатуры нет; ok, записей лога нет', async () => {
    const { api, logger, community, topic } = await withTopic();

    expect(
      await community.writeTopic(GROUP, topic, message('Поток завершён')),
    ).toEqual(ok());

    expect(api.journal).toEqual([
      {
        method: 'sendMessage',
        params: {
          chat_id: CHAT,
          message_thread_id: 2,
          text: 'Поток завершён',
          link_preview_options: { is_disabled: true },
        },
      },
    ]);
    expect(logger.records).toEqual([]);
  });

  test('сообщение уходит в тему: оно в теме подставного порта, в основном чате группы его нет', async () => {
    const { api, community, topic } = await withTopic();

    await community.writeTopic(GROUP, topic, message('Поток завершён'));

    expect(api.topics(CHAT)[0]?.messages.map((line) => line.text)).toEqual([
      'Поток завершён',
    ]);
    expect(api.chat(CHAT)).toEqual([]);
  });

  test('стили текста идут сущностями с UTF-16 смещением', async () => {
    const { api, community, topic } = await withTopic();

    await community.writeTopic(
      GROUP,
      topic,
      message([
        { text: 'Поток ', styles: [] },
        { text: 'завершён', styles: ['bold'] },
      ]),
    );

    expect(api.journal[0]).toMatchObject({
      method: 'sendMessage',
      params: {
        message_thread_id: 2,
        text: 'Поток завершён',
        entities: [{ type: 'bold', offset: 6, length: 8 }],
      },
    });
  });

  test('General («<группа>:1») — обычное сообщение в группу без message_thread_id', async () => {
    const { api, logger, community } = setup();

    expect(await community.writeTopic(GROUP, GENERAL, message('Всем'))).toEqual(
      ok(),
    );

    expect(api.journal).toEqual([
      {
        method: 'sendMessage',
        params: {
          chat_id: CHAT,
          text: 'Всем',
          link_preview_options: { is_disabled: true },
        },
      },
    ]);
    expect(api.journal[0]?.params).not.toHaveProperty('message_thread_id');
    expect(logger.records).toEqual([]);
  });

  test.each([
    ['ноль', '0'],
    ['не число', 'abc'],
    ['пустой', ''],
  ] as const)(
    'handle темы — %s — rejected, порт не вызван, error без значения и текста (разбор общий с renameTopic)',
    async (_, topic) => {
      const { api, logger, community } = setup();

      expect(
        await community.writeTopic(GROUP, topic, message(SECRET_TITLE)),
      ).toEqual(err({ reason: 'rejected' }));

      expect(api.journal).toEqual([]);
      expect(errors(logger)).toHaveLength(1);
      expect(errors(logger)[0]?.meta).toMatchObject({
        operation: 'writeTopic',
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('группа не по формату — rejected, порт не вызван', async () => {
    const { api, community } = setup();

    expect(await community.writeTopic('42', '2', message('Х'))).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
  });

  test('тема не найдена (400 thread not found) — rejected: запись в удалённую тему не идемпотентна', async () => {
    const { api, community, topic } = await withTopic();
    await community.deleteTopic(GROUP, topic);
    api.journal.length = 0;

    expect(await community.writeTopic(GROUP, topic, message('Х'))).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(methods(api)).toEqual(['sendMessage']);
  });

  test.each([
    [403, 'blocked'],
    [400, 'rejected'],
    [429, 'unavailable'],
    [502, 'unavailable'],
  ] as const)(
    'отказ %i — %s, warn с операцией writeTopic и методом sendMessage, без id и текста',
    async (code, reason) => {
      const { api, logger, community, topic } = await withTopic();
      api.failOn('sendMessage', {
        error_code: code,
        description: 'Bad Request: x',
      });

      expect(
        await community.writeTopic(GROUP, topic, message(SECRET_TITLE)),
      ).toEqual(err({ reason }));

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({
        operation: 'writeTopic',
        method: 'sendMessage',
        error_code: code,
      });
      lacks(logger, [GROUP, SECRET_TITLE]);
    },
  );

  test('бросок порта — unavailable, error с операцией и именем ошибки без текста', async () => {
    const { api, logger, community, topic } = await withTopic();
    api.throwNext(new TypeError(`сеть ${GROUP} ${SECRET_TITLE}`));

    expect(
      await community.writeTopic(GROUP, topic, message(SECRET_TITLE)),
    ).toEqual(err({ reason: 'unavailable' }));

    expect(errors(logger)[0]?.meta).toMatchObject({
      operation: 'writeTopic',
      method: 'sendMessage',
      name: 'TypeError',
    });
    lacks(logger, [GROUP, SECRET_TITLE]);
  });
});

describe('TelegramCommunity — темы: лог без данных', () => {
  test('по всем путям: ни id группы, ни handle темы, ни названия, ни текста, ни текста броска (ERR-07)', async () => {
    const { api, logger, community, topic } = await withTopic();

    await community.createTopic(GROUP, SECRET_TITLE);
    api.failOn('createForumTopic', {
      error_code: 403,
      description: 'Forbidden',
    });
    await community.createTopic(GROUP, SECRET_TITLE);
    api.throwNext(new TypeError(`секрет ${GROUP} ${SECRET_TITLE}`));
    await community.renameTopic(GROUP, topic, SECRET_TITLE);
    api.failOn('editForumTopic', {
      error_code: 400,
      description: 'Bad Request',
    });
    await community.renameTopic(GROUP, topic, SECRET_TITLE);
    await community.renameTopic(GROUP, GENERAL, SECRET_TITLE);
    await community.renameTopic('42', topic, SECRET_TITLE);
    api.failOn('deleteForumTopic', {
      error_code: 429,
      description: 'Too Many',
    });
    await community.deleteTopic(GROUP, topic);
    await community.deleteTopic(GROUP, GENERAL);
    api.failOn('sendMessage', { error_code: 400, description: 'Bad Request' });
    await community.writeTopic(GROUP, topic, message(SECRET_TITLE));
    await community.writeTopic(GROUP, 'abc', message(SECRET_TITLE));

    expect(logger.records.length).toBeGreaterThanOrEqual(8);
    expect(logger.records.every((record) => record.source === 'tg-bot')).toBe(
      true,
    );
    lacks(logger, [GROUP, '1004001234567', 'секрет', SECRET_TITLE]);
  });
});
