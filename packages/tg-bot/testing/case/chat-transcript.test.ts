import { describe, expect, test } from 'bun:test';
import { MEMORY_BOT_API_TEXTS } from '../bot-api/memory-bot-api.const';
import type { BotApiCall } from '../bot-api/memory-bot-api.types';
import { STUB_PERSONS, stubWorld } from '../world/telegram-world.fixture';
import { ChatTranscript } from './chat-transcript';

// Стенограмма мира на узле-заглушке: шаги по порядку и после каждого — всё,
// что пришло каждому участнику; детерминизм — метки uuid и кодов ссылок.

const ANNA = STUB_PERSONS.anna.telegram;
const BORIS = STUB_PERSONS.boris.telegram;
const STRANGER = 7777;
const GROUP = -100123;

/** Кнопки ответа заглушки на прочий текст: ряд «Ещё», «Молча» и ссылка «Сайт». */
const KEYS = '  [Ещё] [Молча]\n  [Сайт ↗]';

describe('стенограмма мира', () => {
  test('шаги по порядку — кто что сделал; после каждого — текст, кнопки рядами, кнопка-ссылка без адреса, ответ на нажатие, сообщения другому человеку и чату вне людей', async () => {
    const { world } = await stubWorld();
    const anna = world.person('anna');
    await anna.say('один');
    await anna.press('Ещё');
    await anna.say(`для ${BORIS}: привет`);
    await anna.say('другое');
    await anna.pressIn('один', 'Молча');
    await world.receive(world.updates.joinRequest(GROUP, BORIS));
    await world.receive(world.updates.press(STRANGER, 'more', 1));
    await anna.say(`для ${GROUP}: группе`);

    expect(world.transcript()).toBe(
      [
        `### 1. Анна пишет «один»\n- Анна ← сообщение 1:\n  «ответ: один»\n${KEYS}`,
        `### 2. Анна жмёт «Ещё»\n- Анна, ответ на нажатие: «нажато: ${ANNA}:1»`,
        `### 3. Анна пишет «для ${BORIS}: привет»\n- Борис ← сообщение 1:\n  «привет»`,
        '### 4. Анна пишет «другое»\n- Анна ← сообщение 2:\n  «другое»\n  [Другое] [Глухо]',
        '### 5. Анна жмёт «Молча» в сообщении с «один»\n- Анна, ответ на нажатие без текста',
        '### 6. Апдейт извне: chat_join_request\n- Борис ← сообщение 2:\n  «заявка принята»',
        `### 7. Апдейт извне: callback_query\n- чат ${STRANGER}, ответ на нажатие: «нажато: ${STRANGER}:1»`,
        `### 8. Анна пишет «для ${GROUP}: группе»\n- чат ${GROUP} ← сообщение 1:\n  «группе»`,
      ].join('\n\n'),
    );
    await world.cleanup();
  });

  test('правка на месте: новый текст и «без кнопок», снятые кнопки, удаление — под шагом, который их вызвал', async () => {
    const { world } = await stubWorld();
    const anna = world.person('anna');
    await anna.say('один');
    await anna.say('правь 1: исправлено\nвторой строкой');
    await anna.say('два');
    await anna.say('кнопки 2');
    await anna.say('удали 2');

    expect(world.transcript()).toBe(
      [
        `### 1. Анна пишет «один»\n- Анна ← сообщение 1:\n  «ответ: один»\n${KEYS}`,
        '### 2. Анна пишет «правь 1: исправлено ⏎ второй строкой»\n- Анна, правка сообщения 1:\n  «исправлено\n  второй строкой»\n  без кнопок',
        `### 3. Анна пишет «два»\n- Анна ← сообщение 2:\n  «ответ: два»\n${KEYS}`,
        '### 4. Анна пишет «кнопки 2»\n- Анна, кнопки сообщения 2 сняты',
        '### 5. Анна пишет «удали 2»\n- Анна, удалено сообщение 2',
      ].join('\n\n'),
    );
    await world.cleanup();
  });

  test('«печатает» в стенограмме не видно', () => {
    const journal = [
      {
        method: 'sendChatAction' as const,
        params: { chat_id: 1, action: 'typing' as const },
      },
    ];

    expect(
      ChatTranscript.of({
        journal,
        steps: [{ from: 0, label: 'Анна пишет «раз»' }],
        since: 0,
        people: [],
        pressers: new Map(),
        outcome: () => ({ ok: true, result: true }),
      }),
    ).toBe('### 1. Анна пишет «раз»\n- ничего не пришло');
  });

  /** uuid человека, два случайных uuid и повтор первого, код ссылки и его повтор, не код после start=. */
  const unstable = async (
    world: Awaited<ReturnType<typeof stubWorld>>['world'],
  ) => {
    const anna = world.person('anna');
    const boris = world.person('boris');
    await anna.say(boris.uuid);
    await anna.say('uuid');
    await anna.say('uuid');
    const first = /^uuid: (.+)$/.exec(anna.lines()[1]?.text ?? '')?.[1] ?? '';
    await anna.say(first.toUpperCase());
    await anna.say('ссылка');
    const code = /start=(.+)$/.exec(anna.last().text)?.[1] ?? '';
    await boris.say(`/start ${code}`);
    await anna.say('https://t.me/stub_bot?start=hello');
    return world.transcript();
  };

  test('детерминизм: uuid человека — его именем, прочие uuid и коды ссылок на экран — по порядку появления; два мира с одним путём — одна стенограмма', async () => {
    const one = await stubWorld();
    const two = await stubWorld();

    const first = await unstable(one.world);
    const second = await unstable(two.world);

    expect(first).toBe(
      [
        `### 1. Анна пишет «‹uuid Борис›»\n- Анна ← сообщение 1:\n  «ответ: ‹uuid Борис›»\n${KEYS}`,
        '### 2. Анна пишет «uuid»\n- Анна ← сообщение 2:\n  «uuid: ‹uuid 1›»',
        '### 3. Анна пишет «uuid»\n- Анна ← сообщение 3:\n  «uuid: ‹uuid 2›»',
        `### 4. Анна пишет «‹uuid 1›»\n- Анна ← сообщение 4:\n  «ответ: ‹uuid 1›»\n${KEYS}`,
        '### 5. Анна пишет «ссылка»\n- Анна ← сообщение 5:\n  «ссылка: https://t.me/stub_bot?start=‹код 1›»',
        `### 6. Борис пишет «/start ‹код 1›»\n- Борис ← сообщение 1:\n  «ответ: /start ‹код 1›»\n${KEYS}`,
        `### 7. Анна пишет «https://t.me/stub_bot?start=hello»\n- Анна ← сообщение 6:\n  «ответ: https://t.me/stub_bot?start=hello»\n${KEYS}`,
      ].join('\n\n'),
    );
    expect(second).toBe(first);
    await one.world.cleanup();
    await two.world.cleanup();
  });

  test('правка одних кнопок — «кнопки сообщения N:» и новые ряды; ответ на нажатие вне шагов мира — «кто-то»', async () => {
    const { world } = await stubWorld();
    await world.telegram.sendMessage({ chat_id: ANNA, text: 'один' });
    await world.telegram.editMessageReplyMarkup({
      chat_id: ANNA,
      message_id: 1,
      reply_markup: {
        inline_keyboard: [[{ text: 'Новая', callback_data: 'new' }]],
      },
    });
    await world.telegram.answerCallbackQuery({
      callback_query_id: 'чужое',
      text: 'принято',
    });

    expect(world.transcript()).toBe(
      '### 0. До шагов\n- Анна ← сообщение 1:\n  «один»\n- Анна, кнопки сообщения 1:\n  [Новая]\n- кто-то, ответ на нажатие: «принято»',
    );
    await world.cleanup();
  });

  test('вызов, отказанный портом, — «не дошло» с кодом и описанием, а не пришедшее; номер следующего сообщения — из ответа порта; правка тем же — «не дошло» (D-UI-210)', async () => {
    const { world } = await stubWorld();
    const anna = world.person('anna');
    world.telegram.failNext({
      error_code: 403,
      description: 'Forbidden: bot was blocked by the user',
    });
    await anna.say('один');
    await anna.say('два');
    await anna.say('правь с кнопками 1: ответ: два');

    expect(world.transcript()).toBe(
      [
        '### 1. Анна пишет «один»\n- Анна, не дошло (сообщение): отказ порта 403 «Forbidden: bot was blocked by the user»',
        `### 2. Анна пишет «два»\n- Анна ← сообщение 1:\n  «ответ: два»\n${KEYS}`,
        `### 3. Анна пишет «правь с кнопками 1: ответ: два»\n- Анна, не дошло (правка сообщения 1): отказ порта 400 «${MEMORY_BOT_API_TEXTS.notModified}»`,
      ].join('\n\n'),
    );
    await world.cleanup();
  });

  test('бросок порта — «сбой порта»; вызов без ответа порта — «ответа порта нет»; у кнопок, удаления и ответа на нажатие — своё «что»', async () => {
    const { world } = await stubWorld();
    const { telegram } = world;
    const target = { chat_id: ANNA, message_id: 1 };
    telegram.throwNext();
    await telegram.sendMessage({ chat_id: ANNA, text: 'один' }).catch(() => {});
    telegram.failOn('editMessageReplyMarkup', {
      error_code: 400,
      description: 'нет',
    });
    await telegram.editMessageReplyMarkup(target);
    telegram.failOn('deleteMessage', { error_code: 400, description: 'нет' });
    await telegram.deleteMessage(target);
    telegram.failOn('answerCallbackQuery', {
      error_code: 400,
      description: 'поздно',
    });
    await telegram.answerCallbackQuery({ callback_query_id: 'q', text: 'да' });
    const release = telegram.holdOn('sendMessage');
    const held = telegram.sendMessage({ chat_id: ANNA, text: 'два' });

    expect(world.transcript()).toBe(
      [
        '### 0. До шагов',
        '- Анна, не дошло (сообщение): сбой порта',
        '- Анна, не дошло (кнопки сообщения 1): отказ порта 400 «нет»',
        '- Анна, не дошло (удаление сообщения 1): отказ порта 400 «нет»',
        '- Анна, не дошло (сообщение): ответа порта нет',
        '- кто-то, не дошло (ответ на нажатие): отказ порта 400 «поздно»',
      ].join('\n'),
    );
    release();
    await held;
    await world.cleanup();
  });

  test('сообщения в теме — «, тема n», номер — по счёту темы, как у порта; чат без темы — свой счёт', async () => {
    const { world } = await stubWorld();
    await world.telegram.createForumTopic({ chat_id: GROUP, name: 'Тема' });
    await world.telegram.sendMessage({
      chat_id: GROUP,
      message_thread_id: 2,
      text: 'а',
    });
    await world.telegram.sendMessage({
      chat_id: GROUP,
      message_thread_id: 2,
      text: 'б',
    });
    await world.telegram.sendMessage({ chat_id: GROUP, text: 'в' });

    expect(world.transcript()).toBe(
      `### 0. До шагов\n- чат ${GROUP}, тема 2 ← сообщение 1:\n  «а»\n- чат ${GROUP}, тема 2 ← сообщение 2:\n  «б»\n- чат ${GROUP} ← сообщение 1:\n  «в»`,
    );
    expect(
      world.telegram.topics(GROUP)[0]?.messages.map((m) => m.message_id),
    ).toEqual([1, 2]);
    await world.cleanup();
  });

  test('сообщение одной строкой: текст в кавычках, ряды кнопок подряд через пробел', () => {
    expect(
      ChatTranscript.inline({
        text: 'два\nстроки',
        keyboard: [
          [
            { text: 'А', callback_data: 'a' },
            { text: 'Б', callback_data: 'b' },
          ],
          [{ text: 'Сайт', url: 'https://example.org' }],
        ],
      }),
    ).toBe('«два\nстроки» [А] [Б] [Сайт ↗]');
  });

  test('вызовы до первого шага — «До шагов»; часы и перезапуск — свои шаги, пришедшее после них — под ними, «ничего не пришло» — когда пусто', async () => {
    const { world } = await stubWorld();
    await world.telegram.sendMessage({ chat_id: ANNA, text: 'до шагов' });
    await world.clock('+1h');
    await world.restart();

    expect(world.transcript()).toBe(
      [
        '### 0. До шагов\n- Анна ← сообщение 1:\n  «до шагов»',
        '### 1. Часы +1h\n- Анна ← сообщение 2:\n  «часы: задание прошло»',
        '### 2. Перезапуск узла\n- ничего не пришло',
      ].join('\n\n'),
    );
    await world.cleanup();
  });
});

describe('стенограмма: порядок строк шага', () => {
  /** Отправка в чат `chat` с номером `id`: исход порта — успех. */
  const sent = (chat: number, text: string): BotApiCall => ({
    method: 'sendMessage',
    params: { chat_id: chat, text },
  });
  const press: BotApiCall = {
    method: 'answerCallbackQuery',
    params: { callback_query_id: 'q1', text: 'принято' },
  };

  /** Стенограмма одного шага над журналом `journal`. */
  const render = (journal: readonly BotApiCall[]) => {
    const ids = new Map<string, number>();
    const outcomes = new Map(
      journal.map((call) => {
        const chat =
          'chat_id' in call.params ? String(call.params.chat_id) : '';
        const id = (ids.get(chat) ?? 0) + 1;
        ids.set(chat, id);
        return [call, { ok: true, result: { message_id: id } }] as const;
      }),
    );
    return ChatTranscript.of({
      journal,
      outcome: (call) => outcomes.get(call),
      since: 0,
      steps: [{ label: 'Анна жмёт «Позвать»', from: 0 }],
      people: [
        { telegram: ANNA, name: 'Анна', uuid: crypto.randomUUID() },
        { telegram: BORIS, name: 'Борис', uuid: crypto.randomUUID() },
      ],
      pressers: new Map([['q1', ANNA]]),
    });
  };

  test('перестановка между чатами — та же стенограмма: люди по persons, затем чаты вне людей по id', () => {
    const calls = [
      sent(GROUP, 'группе'),
      sent(BORIS, 'Анна зовёт'),
      press,
      sent(STRANGER, 'чужому'),
      sent(ANNA, 'позвала'),
    ];
    const expected = [
      '### 1. Анна жмёт «Позвать»',
      '- Анна, ответ на нажатие: «принято»',
      '- Анна ← сообщение 1:\n  «позвала»',
      '- Борис ← сообщение 1:\n  «Анна зовёт»',
      `- чат ${GROUP} ← сообщение 1:\n  «группе»`,
      `- чат ${STRANGER} ← сообщение 1:\n  «чужому»`,
    ].join('\n');

    expect(render(calls)).toBe(expected);
    expect(
      render([
        calls[3],
        calls[2],
        calls[1],
        calls[4],
        calls[0],
      ] as BotApiCall[]),
    ).toBe(expected);
  });

  test('ответ на нажатие без нажавшего — последним, после чатов вне людей', () => {
    const lost: BotApiCall = {
      method: 'answerCallbackQuery',
      params: { callback_query_id: 'q2', text: 'чьё-то' },
    };

    expect(render([lost, sent(STRANGER, 'чужому')])).toBe(
      [
        '### 1. Анна жмёт «Позвать»',
        `- чат ${STRANGER} ← сообщение 1:\n  «чужому»`,
        '- кто-то, ответ на нажатие: «чьё-то»',
      ].join('\n'),
    );
  });

  test('перестановка в одном чате — другая стенограмма: в чате порядок журнала', () => {
    const first = render([sent(BORIS, 'раз'), sent(BORIS, 'два')]);
    const swapped = render([sent(BORIS, 'два'), sent(BORIS, 'раз')]);

    expect(first).toBe(
      '### 1. Анна жмёт «Позвать»\n- Борис ← сообщение 1:\n  «раз»\n- Борис ← сообщение 2:\n  «два»',
    );
    expect(swapped).not.toBe(first);
  });
});
