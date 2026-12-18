import { describe, expect, test } from 'bun:test';
import { MemoryBotApi } from '..';

// Контракт подставного порта Bot API: журнал вызовов как есть, `message_id`
// растёт в каждом чате, правка неизвестного и правка тем же содержимым
// отвечают отказом, как Bot API; `failNext` и `throwNext` действуют на один
// следующий вызов. `chat` — сообщения чата глазами собеседника: текст,
// сущности, клавиатура и число правок.

const CHAT = 10;
const OTHER = 20;
const BOLD = [{ type: 'bold', offset: 0, length: 6 }] as const;
const KEYBOARD = {
  inline_keyboard: [[{ text: 'Дальше', callback_data: 'r1' }]],
};

describe('MemoryBotApi — отправка', () => {
  test('message_id растёт в каждом чате отдельно, ответ — ok с message_id', async () => {
    const api = new MemoryBotApi();

    const first = await api.sendMessage({ chat_id: CHAT, text: 'один' });
    const second = await api.sendMessage({ chat_id: CHAT, text: 'два' });
    const other = await api.sendMessage({ chat_id: OTHER, text: 'три' });

    expect(first).toMatchObject({ ok: true, result: { message_id: 1 } });
    expect(second).toMatchObject({ ok: true, result: { message_id: 2 } });
    expect(other).toMatchObject({ ok: true, result: { message_id: 1 } });
  });

  test('журнал — метод и параметры как есть, по порядку вызовов', async () => {
    const api = new MemoryBotApi();
    const send = {
      chat_id: CHAT,
      text: 'Привет',
      entities: [...BOLD],
      reply_markup: KEYBOARD,
      link_preview_options: { is_disabled: true },
    };

    await api.sendMessage(send);
    await api.answerCallbackQuery({ callback_query_id: 'q1', text: 'Ок' });

    expect(api.journal).toEqual([
      { method: 'sendMessage', params: send },
      {
        method: 'answerCallbackQuery',
        params: { callback_query_id: 'q1', text: 'Ок' },
      },
    ]);
  });

  test('answerCallbackQuery — ok', async () => {
    const api = new MemoryBotApi();

    expect(
      await api.answerCallbackQuery({ callback_query_id: 'q1' }),
    ).toMatchObject({ ok: true });
  });
});

describe('MemoryBotApi — правка', () => {
  test('editMessageText показанного — ok, текст, сущности и клавиатура новые, правка посчитана', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({ chat_id: CHAT, text: 'Привет' });

    const edited = await api.editMessageText({
      chat_id: CHAT,
      message_id: 1,
      text: 'Привет',
      entities: [...BOLD],
      reply_markup: KEYBOARD,
    });

    expect(edited).toMatchObject({ ok: true });
    expect(api.chat(CHAT)).toEqual([
      {
        message_id: 1,
        text: 'Привет',
        entities: [...BOLD],
        keyboard: KEYBOARD.inline_keyboard,
        edits: 1,
      },
    ]);
  });

  test('правка неизвестного message_id — 400 «message to edit not found», у обоих методов правки', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({ chat_id: CHAT, text: 'Привет' });

    const text = await api.editMessageText({
      chat_id: CHAT,
      message_id: 99,
      text: 'Пока',
    });
    const markup = await api.editMessageReplyMarkup({
      chat_id: CHAT,
      message_id: 99,
    });

    for (const result of [text, markup]) {
      expect(result).toMatchObject({ ok: false, error_code: 400 });
      expect(result.ok === false && result.description).toContain(
        'message to edit not found',
      );
    }
  });

  test('правка сообщения другого чата по его message_id — 400 «message to edit not found»', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({ chat_id: CHAT, text: 'Привет' });

    const result = await api.editMessageText({
      chat_id: OTHER,
      message_id: 1,
      text: 'Пока',
    });

    expect(result).toMatchObject({ ok: false, error_code: 400 });
    expect(result.ok === false && result.description).toContain(
      'message to edit not found',
    );
  });

  test('editMessageText тем же текстом, сущностями и клавиатурой — 400 «message is not modified», правки нет', async () => {
    const api = new MemoryBotApi();
    const same = {
      chat_id: CHAT,
      text: 'Привет',
      entities: [...BOLD],
      reply_markup: KEYBOARD,
    };
    await api.sendMessage(same);

    const result = await api.editMessageText({ ...same, message_id: 1 });

    expect(result).toMatchObject({ ok: false, error_code: 400 });
    expect(result.ok === false && result.description).toContain(
      'message is not modified',
    );
    expect(api.chat(CHAT)[0]?.edits).toBe(0);
  });

  test('тот же текст с другими сущностями — правка, не отказ', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({ chat_id: CHAT, text: 'Привет' });

    const result = await api.editMessageText({
      chat_id: CHAT,
      message_id: 1,
      text: 'Привет',
      entities: [...BOLD],
    });

    expect(result).toMatchObject({ ok: true });
  });

  test('editMessageReplyMarkup без разметки снимает клавиатуру; повтор — 400 «message is not modified»', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Привет',
      reply_markup: KEYBOARD,
    });

    const removed = await api.editMessageReplyMarkup({
      chat_id: CHAT,
      message_id: 1,
    });
    const again = await api.editMessageReplyMarkup({
      chat_id: CHAT,
      message_id: 1,
    });

    expect(removed).toMatchObject({ ok: true });
    expect(again).toMatchObject({ ok: false, error_code: 400 });
    expect(again.ok === false && again.description).toContain(
      'message is not modified',
    );
    expect(api.chat(CHAT)).toEqual([
      { message_id: 1, text: 'Привет', entities: [], keyboard: [], edits: 1 },
    ]);
  });

  test('editMessageText без reply_markup снимает клавиатуру, как Bot API', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Привет',
      reply_markup: KEYBOARD,
    });

    await api.editMessageText({ chat_id: CHAT, message_id: 1, text: 'Пока' });

    expect(api.chat(CHAT)[0]).toMatchObject({ text: 'Пока', keyboard: [] });
  });
});

describe('MemoryBotApi — style, disabled и date_time', () => {
  const NOT_MODIFIED = {
    ok: false,
    error_code: 400,
    description: expect.stringContaining('not modified'),
  };

  /** Сообщение 1 с кнопкой и датой; правку шлём editMessageText с теми же полями, кроме одного. */
  const shown = async (
    button: { text: string; callback_data: string; style?: 'primary' },
    format: 'd' | 'dt' = 'd',
    unix: number = 1_800_000_000,
  ) => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Срок: завтра',
      entities: [
        {
          type: 'date_time',
          offset: 6,
          length: 6,
          unix_time: unix,
          date_time_format: format,
        },
      ],
      reply_markup: { inline_keyboard: [[button]] },
    });
    return api;
  };

  const edit = (
    api: MemoryBotApi,
    button: {
      text: string;
      callback_data: string;
      style?: 'danger' | 'primary';
    },
    format: 'd' | 'dt' = 'd',
    unix: number = 1_800_000_000,
  ) =>
    api.editMessageText({
      chat_id: CHAT,
      message_id: 1,
      text: 'Срок: завтра',
      entities: [
        {
          type: 'date_time',
          offset: 6,
          length: 6,
          unix_time: unix,
          date_time_format: format,
        },
      ],
      reply_markup: { inline_keyboard: [[button]] },
    });

  const BUTTON = {
    text: 'Готово',
    callback_data: 'r1',
    style: 'primary',
  } as const;

  test('те же кнопка со style и дата — «message is not modified»', async () => {
    const api = await shown(BUTTON);

    expect(await edit(api, BUTTON)).toMatchObject(NOT_MODIFIED);
    expect(api.chat(CHAT)[0]?.edits).toBe(0);
  });

  test('правка только style — принята, не «not modified»', async () => {
    const api = await shown(BUTTON);

    expect(await edit(api, { ...BUTTON, style: 'danger' })).toMatchObject({
      ok: true,
    });
    expect(api.chat(CHAT)[0]?.edits).toBe(1);
  });

  test('снятие style (поле убрано) — принято', async () => {
    const api = await shown(BUTTON);

    expect(
      await edit(api, { text: 'Готово', callback_data: 'r1' }),
    ).toMatchObject({ ok: true });
  });

  test('правка только unix_time или только формата сущности — принята', async () => {
    const api = await shown(BUTTON);

    expect(await edit(api, BUTTON, 'd', 1_800_000_060)).toMatchObject({
      ok: true,
    });
    expect(await edit(api, BUTTON, 'dt', 1_800_000_060)).toMatchObject({
      ok: true,
    });
    expect(await edit(api, BUTTON, 'dt', 1_800_000_060)).toMatchObject(
      NOT_MODIFIED,
    );
    expect(api.chat(CHAT)[0]?.edits).toBe(2);
  });

  test('правка только disabled: кнопка с той же подписью становится отключённой — принята; повтор — «not modified»', async () => {
    const api = await shown({ text: 'Готово', callback_data: 'r1' });
    const disable = () =>
      api.editMessageReplyMarkup({
        chat_id: CHAT,
        message_id: 1,
        reply_markup: { inline_keyboard: [[{ text: 'Готово', disabled: {} }]] },
      });

    expect(await disable()).toMatchObject({ ok: true });
    expect(await disable()).toMatchObject(NOT_MODIFIED);
    expect(api.chat(CHAT)[0]?.edits).toBe(1);
  });

  test('журнал и чат хранят style, disabled и date_time как отправлены', async () => {
    const api = new MemoryBotApi();
    const send = {
      chat_id: CHAT,
      text: 'Срок: завтра',
      entities: [
        {
          type: 'date_time' as const,
          offset: 6,
          length: 6,
          unix_time: 1_800_000_000,
          date_time_format: 'r',
        },
      ],
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Готово', callback_data: 'r1', style: 'success' as const }],
          [{ text: 'Было', disabled: {} }],
        ],
      },
    };

    await api.sendMessage(send);

    expect(api.journal).toEqual([{ method: 'sendMessage', params: send }]);
    expect(api.chat(CHAT)[0]).toMatchObject({
      entities: send.entities,
      keyboard: send.reply_markup.inline_keyboard,
    });
    expect(api.chat(CHAT)[0]?.keyboard[1]?.[0]).not.toHaveProperty(
      'callback_data',
    );
  });
});

describe('MemoryBotApi — url-кнопки (D-UI-142)', () => {
  const NOT_MODIFIED = {
    ok: false,
    error_code: 400,
    description: expect.stringContaining('not modified'),
  };
  const JOIN = { text: 'Войти', url: 'https://example.org/join' };

  const shown = async (button: { text: string; url: string }) => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Войди',
      reply_markup: { inline_keyboard: [[button]] },
    });
    return api;
  };

  const edit = (api: MemoryBotApi, button: { text: string; url: string }) =>
    api.editMessageText({
      chat_id: CHAT,
      message_id: 1,
      text: 'Войди',
      reply_markup: { inline_keyboard: [[button]] },
    });

  test('журнал и чат хранят url-кнопку как отправлена, без callback_data', async () => {
    const api = new MemoryBotApi();
    const send = {
      chat_id: CHAT,
      text: 'Войди',
      reply_markup: {
        inline_keyboard: [[JOIN], [{ text: 'Готово', callback_data: 'r1' }]],
      },
    };

    await api.sendMessage(send);

    expect(api.journal).toEqual([{ method: 'sendMessage', params: send }]);
    expect(api.chat(CHAT)[0]?.keyboard).toEqual(
      send.reply_markup.inline_keyboard,
    );
    expect(api.chat(CHAT)[0]?.keyboard[0]?.[0]).not.toHaveProperty(
      'callback_data',
    );
  });

  test('те же текст и url-кнопка — «message is not modified»', async () => {
    const api = await shown(JOIN);

    expect(await edit(api, JOIN)).toMatchObject(NOT_MODIFIED);
    expect(api.chat(CHAT)[0]?.edits).toBe(0);
  });

  test('правка только адреса url-кнопки — принята, не «not modified»; повтор — «not modified»', async () => {
    const api = await shown(JOIN);
    const moved = { ...JOIN, url: 'https://example.org/moved' };

    expect(await edit(api, moved)).toMatchObject({ ok: true });
    expect(await edit(api, moved)).toMatchObject(NOT_MODIFIED);
    expect(api.chat(CHAT)[0]?.keyboard).toEqual([[moved]]);
    expect(api.chat(CHAT)[0]?.edits).toBe(1);
  });

  test('url-кнопка вместо callback-кнопки с той же подписью — правка принята', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Войди',
      reply_markup: {
        inline_keyboard: [[{ text: JOIN.text, callback_data: 'r1' }]],
      },
    });

    expect(await edit(api, JOIN)).toMatchObject({ ok: true });
  });
});

describe('MemoryBotApi — заданные сбои', () => {
  test('failNext — следующий вызов получает этот отказ, вызов после него — обычный', async () => {
    const api = new MemoryBotApi();
    api.failNext({
      error_code: 429,
      description: 'Too Many Requests: retry after 5',
      parameters: { retry_after: 5 },
    });

    const failed = await api.sendMessage({ chat_id: CHAT, text: 'один' });
    const sent = await api.sendMessage({ chat_id: CHAT, text: 'два' });

    expect(failed).toEqual({
      ok: false,
      error_code: 429,
      description: 'Too Many Requests: retry after 5',
      parameters: { retry_after: 5 },
    });
    expect(sent).toMatchObject({ ok: true, result: { message_id: 1 } });
  });

  test('failNext — вызов в журнале есть, в чате сообщения нет', async () => {
    const api = new MemoryBotApi();
    api.failNext({
      error_code: 403,
      description: 'Forbidden: bot was blocked',
    });

    await api.sendMessage({ chat_id: CHAT, text: 'один' });

    expect(api.journal.map((call) => call.method)).toEqual(['sendMessage']);
    expect(api.chat(CHAT)).toEqual([]);
  });

  test('failNext действует и на answerCallbackQuery', async () => {
    const api = new MemoryBotApi();
    api.failNext({
      error_code: 400,
      description: 'Bad Request: query is too old',
    });

    expect(
      await api.answerCallbackQuery({ callback_query_id: 'q1' }),
    ).toMatchObject({ ok: false, error_code: 400 });
  });

  test('throwNext — следующий вызов бросает, вызов после него — обычный', async () => {
    const api = new MemoryBotApi();
    api.throwNext();

    await expect(
      api.sendMessage({ chat_id: CHAT, text: 'один' }),
    ).rejects.toBeInstanceOf(Error);
    expect(await api.sendMessage({ chat_id: CHAT, text: 'два' })).toMatchObject(
      { ok: true, result: { message_id: 1 } },
    );
  });

  test('throwNext с ошибкой — бросает именно её', async () => {
    const api = new MemoryBotApi();
    const failure = new TypeError('сеть недоступна');
    api.throwNext(failure);

    await expect(
      api.editMessageText({ chat_id: CHAT, message_id: 1, text: 'х' }),
    ).rejects.toBe(failure);
  });
});

describe('MemoryBotApi — исход вызова журнала', () => {
  test('outcome: ответ порта — тот же, что получил вызов; отказ — его код и описание; бросок — thrown; журнал прежний', async () => {
    const api = new MemoryBotApi();
    const sent = await api.sendMessage({ chat_id: CHAT, text: 'один' });
    api.failNext({ error_code: 403, description: 'Forbidden' });
    await api.sendMessage({ chat_id: CHAT, text: 'два' });
    api.throwNext();
    await api.sendMessage({ chat_id: CHAT, text: 'три' }).catch(() => {});

    const [first, second, third] = api.journal;
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('в журнале нет трёх вызовов');
    }
    expect(api.outcome(first)).toEqual(sent);
    expect(api.outcome(second)).toEqual({
      ok: false,
      error_code: 403,
      description: 'Forbidden',
    });
    expect(api.outcome(third)).toBe('thrown');
    expect(api.journal.map((call) => call.params)).toEqual([
      { chat_id: CHAT, text: 'один' },
      { chat_id: CHAT, text: 'два' },
      { chat_id: CHAT, text: 'три' },
    ]);
  });

  test('outcome: вызов, придержанный holdOn, — исхода нет до release; вызов не из журнала — исхода нет', async () => {
    const api = new MemoryBotApi();
    const release = api.holdOn('sendMessage');
    const pending = api.sendMessage({ chat_id: CHAT, text: 'один' });
    const [held] = api.journal;
    if (held === undefined) throw new Error('вызова нет в журнале');

    expect(api.outcome(held)).toBeUndefined();
    release();
    await pending;
    expect(api.outcome(held)).toMatchObject({ ok: true });
    expect(
      api.outcome({
        method: 'sendMessage',
        params: { chat_id: CHAT, text: 'один' },
      }),
    ).toBeUndefined();
  });
});

describe('MemoryBotApi — чат глазами собеседника', () => {
  test('строка на каждое отправленное сообщение по порядку: текст, сущности, клавиатура, число правок', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({
      chat_id: CHAT,
      text: 'Привет',
      entities: [...BOLD],
      reply_markup: KEYBOARD,
    });
    await api.sendMessage({ chat_id: CHAT, text: 'Второе' });
    await api.sendMessage({ chat_id: OTHER, text: 'Чужое' });
    await api.editMessageText({ chat_id: CHAT, message_id: 2, text: 'Ещё' });
    await api.editMessageText({ chat_id: CHAT, message_id: 2, text: 'Снова' });

    expect(api.chat(CHAT)).toEqual([
      {
        message_id: 1,
        text: 'Привет',
        entities: [...BOLD],
        keyboard: KEYBOARD.inline_keyboard,
        edits: 0,
      },
      { message_id: 2, text: 'Снова', entities: [], keyboard: [], edits: 2 },
    ]);
    expect(api.chat(OTHER)).toEqual([
      { message_id: 1, text: 'Чужое', entities: [], keyboard: [], edits: 0 },
    ]);
  });

  test('отказ правки чат не меняет', async () => {
    const api = new MemoryBotApi();
    await api.sendMessage({ chat_id: CHAT, text: 'Привет' });
    api.failNext({ error_code: 500, description: 'Internal Server Error' });

    await api.editMessageText({ chat_id: CHAT, message_id: 1, text: 'Пока' });

    expect(api.chat(CHAT)).toEqual([
      { message_id: 1, text: 'Привет', entities: [], keyboard: [], edits: 0 },
    ]);
  });

  test('чат без сообщений — пусто', () => {
    expect(new MemoryBotApi().chat(CHAT)).toEqual([]);
  });
});

describe('MemoryBotApi — меню команд', () => {
  const PARAMS = {
    commands: [{ command: 'tasks', description: 'Мои задачи' }],
    scope: { type: 'all_private_chats' as const },
  };

  test('setMyCommands — ok с result true, журнал — метод и параметры как есть', async () => {
    const api = new MemoryBotApi();

    expect(await api.setMyCommands(PARAMS)).toEqual({ ok: true, result: true });
    expect(api.journal).toEqual([{ method: 'setMyCommands', params: PARAMS }]);
  });

  test('повторный setMyCommands тем же списком — снова ok: модели меню у подставного порта нет', async () => {
    const api = new MemoryBotApi();

    await api.setMyCommands(PARAMS);

    expect(await api.setMyCommands(PARAMS)).toEqual({ ok: true, result: true });
    expect(api.journal).toHaveLength(2);
  });

  test('setMyCommands чат не создаёт: чаты и message_id нетронуты', async () => {
    const api = new MemoryBotApi();

    await api.setMyCommands(PARAMS);
    const sent = await api.sendMessage({ chat_id: CHAT, text: 'один' });

    expect(sent).toMatchObject({ ok: true, result: { message_id: 1 } });
    expect(api.chat(CHAT)).toHaveLength(1);
  });
});

// Операции группы: журнал как есть, ответ ok с result true, модели
// членства нет (TST-09). `failOn(method, failure)` — отказ на один следующий
// вызов именно этого метода, `holdOn(method)` — один следующий вызов метода
// ждёт `release` (без таймеров): так тест ставит очередь сообщества.

const GROUP = -1004001234567;
const MEMBER = 7350001234;
const BAN = { chat_id: GROUP, user_id: MEMBER, until_date: 1_700_000_060 };
const UNBAN = { chat_id: GROUP, user_id: MEMBER, only_if_banned: true };
const APPROVE = { chat_id: GROUP, user_id: MEMBER };
const DECLINE = { chat_id: GROUP, user_id: MEMBER };

/** Ждёт условия микрозадачами, без таймеров; не наступило — тест падает явно. */
const until = async (condition: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 1000; turn += 1) {
    if (condition()) return;
    await Promise.resolve();
  }
  throw new Error('условие не наступило');
};

describe('MemoryBotApi — операции группы', () => {
  test('banChatMember, unbanChatMember, approveChatJoinRequest, declineChatJoinRequest — ok с result true, журнал — метод и параметры как есть', async () => {
    const api = new MemoryBotApi();

    expect(await api.banChatMember(BAN)).toEqual({ ok: true, result: true });
    expect(await api.unbanChatMember(UNBAN)).toEqual({
      ok: true,
      result: true,
    });
    expect(await api.approveChatJoinRequest(APPROVE)).toEqual({
      ok: true,
      result: true,
    });
    expect(await api.declineChatJoinRequest(DECLINE)).toEqual({
      ok: true,
      result: true,
    });
    expect(api.journal).toEqual([
      { method: 'banChatMember', params: BAN },
      { method: 'unbanChatMember', params: UNBAN },
      { method: 'approveChatJoinRequest', params: APPROVE },
      { method: 'declineChatJoinRequest', params: DECLINE },
    ]);
  });

  test('операции группы чат не создают и message_id не трогают', async () => {
    const api = new MemoryBotApi();

    await api.banChatMember(BAN);
    const sent = await api.sendMessage({ chat_id: GROUP, text: 'один' });

    expect(sent).toMatchObject({ ok: true, result: { message_id: 1 } });
  });

  test('повторный ban того же участника — снова ok: модели членства у подставного порта нет', async () => {
    const api = new MemoryBotApi();

    await api.banChatMember(BAN);

    expect(await api.banChatMember(BAN)).toEqual({ ok: true, result: true });
    expect(api.journal).toHaveLength(2);
  });
});

// Темы форума (D-UI-140): id тем в чате с 2 (1 — General), не переиспользуются;
// сообщение в тему лежит в теме, а не в основном чате; неизвестная и удалённая
// тема — 400 «thread not found»; переименование тем же названием —
// 400 «TOPIC_NOT_MODIFIED»; удаление чистит сообщения темы. Описания — как у Bot API.

describe('MemoryBotApi — темы форума', () => {
  const TOPIC = (id: number) => ({ chat_id: GROUP, message_thread_id: id });

  test('createForumTopic — ok с message_thread_id, с 2 и далее по порядку, в каждом чате отдельно; журнал — метод и параметры как есть', async () => {
    const api = new MemoryBotApi();

    const first = await api.createForumTopic({
      chat_id: GROUP,
      name: 'Поток 1',
    });
    const second = await api.createForumTopic({
      chat_id: GROUP,
      name: 'Поток 2',
    });
    const other = await api.createForumTopic({
      chat_id: CHAT,
      name: 'Другой чат',
    });

    expect(first).toMatchObject({ ok: true, result: { message_thread_id: 2 } });
    expect(second).toMatchObject({
      ok: true,
      result: { message_thread_id: 3 },
    });
    expect(other).toMatchObject({ ok: true, result: { message_thread_id: 2 } });
    expect(api.journal).toEqual([
      {
        method: 'createForumTopic',
        params: { chat_id: GROUP, name: 'Поток 1' },
      },
      {
        method: 'createForumTopic',
        params: { chat_id: GROUP, name: 'Поток 2' },
      },
      {
        method: 'createForumTopic',
        params: { chat_id: CHAT, name: 'Другой чат' },
      },
    ]);
  });

  test('topics(чат) — темы по порядку создания: номер, название и сообщения; чат без тем — пусто', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 2' });

    expect(api.topics(GROUP)).toEqual([
      { message_thread_id: 2, name: 'Поток 1', messages: [] },
      { message_thread_id: 3, name: 'Поток 2', messages: [] },
    ]);
    expect(api.topics(CHAT)).toEqual([]);
  });

  test('editForumTopic — ok с result true, название новое', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });

    expect(
      await api.editForumTopic({ ...TOPIC(2), name: 'Поток 1 ✓' }),
    ).toEqual({ ok: true, result: true });

    expect(api.topics(GROUP)[0]?.name).toBe('Поток 1 ✓');
    expect(api.journal.at(-1)).toEqual({
      method: 'editForumTopic',
      params: { ...TOPIC(2), name: 'Поток 1 ✓' },
    });
  });

  test('editForumTopic тем же названием — 400 «TOPIC_NOT_MODIFIED», название прежнее', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });

    const outcome = await api.editForumTopic({ ...TOPIC(2), name: 'Поток 1' });

    expect(outcome).toMatchObject({ ok: false, error_code: 400 });
    expect(JSON.stringify(outcome)).toContain('TOPIC_NOT_MODIFIED');
    expect(api.topics(GROUP)[0]?.name).toBe('Поток 1');
  });

  test('editForumTopic неизвестной темы и темы другого чата — 400 «thread not found»', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: CHAT, name: 'Поток 1' });

    for (const params of [
      { ...TOPIC(9), name: 'Х' },
      { chat_id: GROUP, message_thread_id: 2, name: 'Х' },
    ]) {
      const outcome = await api.editForumTopic(params);

      expect(outcome).toMatchObject({ ok: false, error_code: 400 });
      expect(JSON.stringify(outcome).toLowerCase()).toContain(
        'thread not found',
      );
    }
    expect(api.topics(CHAT)[0]?.name).toBe('Поток 1');
  });

  test('deleteForumTopic — ok с result true, темы нет в topics, номер не выдаётся заново', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 2' });

    expect(await api.deleteForumTopic(TOPIC(2))).toEqual({
      ok: true,
      result: true,
    });
    const third = await api.createForumTopic({
      chat_id: GROUP,
      name: 'Поток 3',
    });

    expect(api.topics(GROUP).map((topic) => topic.message_thread_id)).toEqual([
      3, 4,
    ]);
    expect(third).toMatchObject({ ok: true, result: { message_thread_id: 4 } });
  });

  test('deleteForumTopic неизвестной или уже удалённой темы — 400 «thread not found», как Bot API', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    await api.deleteForumTopic(TOPIC(2));

    for (const id of [2, 9]) {
      const outcome = await api.deleteForumTopic(TOPIC(id));

      expect(outcome).toMatchObject({ ok: false, error_code: 400 });
      expect(JSON.stringify(outcome).toLowerCase()).toContain(
        'thread not found',
      );
    }
  });

  test('sendMessage с message_thread_id — ok с message_id, сообщение в теме: текст, сущности, клавиатура; в основном чате его нет; журнал — параметры как есть', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    const send = {
      chat_id: GROUP,
      message_thread_id: 2,
      text: 'Привет',
      entities: [...BOLD],
      link_preview_options: { is_disabled: true },
    };

    const sent = await api.sendMessage(send);

    expect(sent).toMatchObject({ ok: true });
    expect(
      (sent as { result: { message_id: number } }).result.message_id,
    ).toBeGreaterThanOrEqual(1);
    expect(api.topics(GROUP)[0]?.messages).toEqual([
      expect.objectContaining({
        text: 'Привет',
        entities: [...BOLD],
        keyboard: [],
        edits: 0,
      }),
    ]);
    expect(api.chat(GROUP)).toEqual([]);
    expect(api.journal.at(-1)).toEqual({ method: 'sendMessage', params: send });
  });

  test('сообщения темы идут по порядку; у разных тем — раздельно', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 2' });

    await api.sendMessage({ ...TOPIC(2), text: 'один' });
    await api.sendMessage({ ...TOPIC(3), text: 'другой' });
    await api.sendMessage({ ...TOPIC(2), text: 'два' });

    expect(
      api.topics(GROUP).map((topic) => topic.messages.map((line) => line.text)),
    ).toEqual([['один', 'два'], ['другой']]);
  });

  test('sendMessage в неизвестную тему — 400 «thread not found», сообщения нет; без message_thread_id — как прежде, в основной чат', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });

    const outcome = await api.sendMessage({ ...TOPIC(9), text: 'в никуда' });
    const plain = await api.sendMessage({ chat_id: GROUP, text: 'в чат' });

    expect(outcome).toMatchObject({ ok: false, error_code: 400 });
    expect(JSON.stringify(outcome).toLowerCase()).toContain('thread not found');
    expect(api.topics(GROUP)[0]?.messages).toEqual([]);
    expect(plain).toMatchObject({ ok: true });
    expect(api.chat(GROUP).map((line) => line.text)).toEqual(['в чат']);
  });

  test('sendMessage в удалённую тему — 400 «thread not found»; удаление темы чистит её сообщения', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    await api.sendMessage({ ...TOPIC(2), text: 'один' });
    await api.deleteForumTopic(TOPIC(2));

    const outcome = await api.sendMessage({ ...TOPIC(2), text: 'два' });

    expect(outcome).toMatchObject({ ok: false, error_code: 400 });
    expect(JSON.stringify(outcome).toLowerCase()).toContain('thread not found');
    expect(api.topics(GROUP)).toEqual([]);
  });

  test('failOn(createForumTopic) — отказ, вызов в журнале, темы нет и номер не потрачен', async () => {
    const api = new MemoryBotApi();
    api.failOn('createForumTopic', {
      error_code: 400,
      description: 'Bad Request: the chat is not a forum',
    });

    const failed = await api.createForumTopic({ chat_id: GROUP, name: 'Х' });
    const created = await api.createForumTopic({ chat_id: GROUP, name: 'Х' });

    expect(failed).toMatchObject({ ok: false, error_code: 400 });
    expect(created).toMatchObject({
      ok: true,
      result: { message_thread_id: 2 },
    });
    expect(api.topics(GROUP)).toHaveLength(1);
    expect(api.journal.map((call) => call.method)).toEqual([
      'createForumTopic',
      'createForumTopic',
    ]);
  });

  test('failNext и throwNext действуют на операции тем: правка и удаление не происходят', async () => {
    const api = new MemoryBotApi();
    await api.createForumTopic({ chat_id: GROUP, name: 'Поток 1' });
    api.failNext({ error_code: 403, description: 'Forbidden' });
    const edit = await api.editForumTopic({ ...TOPIC(2), name: 'Х' });
    api.throwNext(new TypeError('сеть'));
    await expect(api.deleteForumTopic(TOPIC(2))).rejects.toBeInstanceOf(
      TypeError,
    );

    expect(edit).toMatchObject({ ok: false, error_code: 403 });
    expect(api.topics(GROUP)).toEqual([
      { message_thread_id: 2, name: 'Поток 1', messages: [] },
    ]);
  });
});

describe('MemoryBotApi — failOn', () => {
  const FAILURE = { error_code: 400, description: 'Bad Request: x' };

  test('failOn(method) бьёт по следующему вызову этого метода; вызов в журнале, следующий вызов — обычный', async () => {
    const api = new MemoryBotApi();
    api.failOn('unbanChatMember', FAILURE);

    expect(await api.unbanChatMember(UNBAN)).toEqual({ ok: false, ...FAILURE });
    expect(await api.unbanChatMember(UNBAN)).toEqual({
      ok: true,
      result: true,
    });
    expect(api.journal.map((call) => call.method)).toEqual([
      'unbanChatMember',
      'unbanChatMember',
    ]);
  });

  test('failOn бьёт только по своему методу: вызовы других проходят и отказ не расходуют', async () => {
    const api = new MemoryBotApi();
    api.failOn('unbanChatMember', FAILURE);

    expect(await api.banChatMember(BAN)).toEqual({ ok: true, result: true });
    expect(
      await api.sendMessage({ chat_id: MEMBER, text: 'один' }),
    ).toMatchObject({ ok: true });
    expect(await api.unbanChatMember(UNBAN)).toEqual({ ok: false, ...FAILURE });
  });

  test('failOn с retry_after и migrate_to_chat_id — параметры в ответе как есть', async () => {
    const api = new MemoryBotApi();
    api.failOn('banChatMember', {
      error_code: 400,
      description: 'Bad Request: group chat was upgraded to a supergroup chat',
      parameters: { migrate_to_chat_id: -1009990001111 },
    });

    expect(await api.banChatMember(BAN)).toEqual({
      ok: false,
      error_code: 400,
      description: 'Bad Request: group chat was upgraded to a supergroup chat',
      parameters: { migrate_to_chat_id: -1009990001111 },
    });
  });
});

describe('MemoryBotApi — reached', () => {
  test('условие уже выполнено — разрешается сразу; иначе — при записи вызова, после которой оно стало истинным', async () => {
    const api = new MemoryBotApi();
    let reached = false;

    await api.reached((journal) => journal.length === 0);
    const waiting = api
      .reached((journal) => journal.length === 2)
      .then(() => {
        reached = true;
      });
    await api.banChatMember(BAN);
    await Promise.resolve();
    expect(reached).toBe(false);
    await api.unbanChatMember(UNBAN);
    await waiting;

    expect(reached).toBe(true);
  });

  test('вызов придержан holdOn — условие уже достигнуто: вызов в журнале до release', async () => {
    const api = new MemoryBotApi();
    const release = api.holdOn('banChatMember');

    const held = api.banChatMember(BAN);
    await api.reached((journal) => journal.length === 1);
    release();

    expect(await held).toEqual({ ok: true, result: true });
  });
});

describe('MemoryBotApi — holdOn', () => {
  test('holdOn держит вызов до release: вызов уже в журнале, ответа нет; после release — обычный ответ', async () => {
    const api = new MemoryBotApi();
    const release = api.holdOn('banChatMember');
    let answered = false;

    const call = api.banChatMember(BAN).then((answer) => {
      answered = true;
      return answer;
    });
    await until(() => api.journal.length === 1);
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();

    expect(answered).toBe(false);
    release();
    expect(await call).toEqual({ ok: true, result: true });
  });

  test('holdOn держит только свой метод и только один следующий вызов', async () => {
    const api = new MemoryBotApi();
    const release = api.holdOn('banChatMember');

    const held = api.banChatMember(BAN);
    await until(() => api.journal.length === 1);
    expect(await api.unbanChatMember(UNBAN)).toEqual({
      ok: true,
      result: true,
    });
    release();
    await held;

    expect(await api.banChatMember(BAN)).toEqual({ ok: true, result: true });
    expect(api.journal.map((call) => call.method)).toEqual([
      'banChatMember',
      'unbanChatMember',
      'banChatMember',
    ]);
  });

  test('holdOn и failOn на один метод — после release вызов получает отказ', async () => {
    const api = new MemoryBotApi();
    api.failOn('banChatMember', { error_code: 403, description: 'Forbidden' });
    const release = api.holdOn('banChatMember');

    const held = api.banChatMember(BAN);
    await until(() => api.journal.length === 1);
    release();

    expect(await held).toEqual({
      ok: false,
      error_code: 403,
      description: 'Forbidden',
    });
  });
});
