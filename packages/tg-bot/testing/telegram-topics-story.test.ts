import { describe, expect, test } from 'bun:test';
import { err, ok } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CommunityTopics } from 'dmg-ui/chat-ui';
import { TelegramMessenger } from 'dmg-ui/tg-bot';
import { MemoryBotApi } from '.';

// Сторис тем сообщества на Telegram (D-UI-140): настоящие `CommunityTopics` и
// `TelegramMessenger` на подставном порту Bot API; проверки — в терминах
// Telegram: какие вызовы ушли в порт. Вызовы с handle не по формату, лимит
// названия, коды отказов и лог без данных по операциям — `telegram-community`
// и `community-topics` (TST-08): здесь только то, что они работают вместе.

const KEY1 = testUuid(11);
const KEY2 = testUuid(12);
const GROUP1 = -1004001234567;
const GROUP2 = -1004007654321;

/** Мир: темы двух сообществ на Telegram; ключ → handle группы по таблице. */
const world = () => {
  const logger = new MemoryLogger();
  const api = new MemoryBotApi();
  const messenger = new TelegramMessenger({ api, logger });
  const handles = new Map([
    [KEY1, String(GROUP1)],
    [KEY2, String(GROUP2)],
  ]);
  const topics = new CommunityTopics({
    messenger,
    handles: async (key) => handles.get(key),
    logger,
  });
  return { api, logger, topics };
};

describe('сообщество на Telegram — темы (CommunityTopics)', () => {
  test('create → createForumTopic в группе ключа, handle — message_thread_id строкой; rename → editForumTopic; remove → deleteForumTopic', async () => {
    const { api, topics } = world();

    const created = await topics.create(KEY1, 'Поток 7');
    expect(created).toEqual(ok('2'));
    expect(await topics.rename(KEY1, '2', 'Поток 7 ✓')).toEqual(ok());
    expect(await topics.remove(KEY1, '2')).toEqual(ok());

    expect(api.journal).toEqual([
      {
        method: 'createForumTopic',
        params: { chat_id: GROUP1, name: 'Поток 7' },
      },
      {
        method: 'editForumTopic',
        params: { chat_id: GROUP1, message_thread_id: 2, name: 'Поток 7 ✓' },
      },
      {
        method: 'deleteForumTopic',
        params: { chat_id: GROUP1, message_thread_id: 2 },
      },
    ]);
  });

  test('темы разных сообществ — в своих группах', async () => {
    const { api, topics } = world();

    await topics.create(KEY1, 'Поток 1');
    await topics.create(KEY2, 'Поток 2');

    expect(api.journal.map((call) => call.params)).toEqual([
      { chat_id: GROUP1, name: 'Поток 1' },
      { chat_id: GROUP2, name: 'Поток 2' },
    ]);
  });

  test('повтор удаления (Telegram отвечает «thread not found») — ok; повтор переименования тем же названием (TOPIC_NOT_MODIFIED) — ok', async () => {
    const { topics } = world();
    await topics.create(KEY1, 'Поток 7');

    expect(await topics.rename(KEY1, '2', 'Поток 7')).toEqual(ok());
    expect(await topics.remove(KEY1, '2')).toEqual(ok());
    expect(await topics.remove(KEY1, '2')).toEqual(ok());
  });

  test('General («1») не удаляется и не переименовывается: rejected, вызова Bot API нет', async () => {
    const { api, topics } = world();

    expect(await topics.remove(KEY1, '1')).toEqual(err({ reason: 'rejected' }));
    expect(await topics.rename(KEY1, '1', 'Х')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
  });

  test('название длиннее 128 знаков UTF-16 уходит обрезанным: 127 знаков и …', async () => {
    const { api, topics } = world();

    await topics.create(KEY1, 'я'.repeat(200));

    expect(api.journal[0]).toEqual({
      method: 'createForumTopic',
      params: { chat_id: GROUP1, name: `${'я'.repeat(127)}…` },
    });
  });

  test('сообщество без handle группы — rejected, вызова Bot API нет', async () => {
    const { api, topics } = world();

    expect(await topics.create(testUuid(99), 'Поток 7')).toEqual(
      err({ reason: 'rejected' }),
    );

    expect(api.journal).toEqual([]);
  });

  test('отказ Telegram доходит причиной: бота исключили — blocked, не форум — rejected, лимит — unavailable', async () => {
    const { api, topics } = world();
    api.failOn('createForumTopic', {
      error_code: 403,
      description: 'Forbidden',
    });
    expect(await topics.create(KEY1, 'Х')).toEqual(err({ reason: 'blocked' }));
    api.failOn('createForumTopic', {
      error_code: 400,
      description: 'Bad Request: the chat is not a forum',
    });
    expect(await topics.create(KEY1, 'Х')).toEqual(err({ reason: 'rejected' }));
    api.failOn('createForumTopic', {
      error_code: 429,
      description: 'Too Many Requests: retry after 5',
    });
    expect(await topics.create(KEY1, 'Х')).toEqual(
      err({ reason: 'unavailable' }),
    );
  });

  test('лог мира не содержит ключей сообществ, id групп, handle тем и названий (ERR-07)', async () => {
    const { api, logger, topics } = world();
    api.failOn('createForumTopic', {
      error_code: 403,
      description: 'Forbidden',
    });

    await topics.create(KEY1, 'секретное-название');
    await topics.create(KEY1, 'я'.repeat(200));
    await topics.rename(KEY1, '1', 'секретное-название');
    await topics.remove(KEY1, '2');
    await topics.remove(KEY1, '2');

    const json = JSON.stringify(logger.records);
    for (const secret of [KEY1, KEY2, GROUP1, GROUP2, 'секретное', 'яяя']) {
      expect(json).not.toContain(String(secret));
    }
  });
});
