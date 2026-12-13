import { describe, expect, test } from 'bun:test';
import { Trace } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  AssignTaskUcDef,
  CreateTaskUcDef,
  ExampleApp,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import { FORM_TEXTS } from 'dmg-ui';
import { Conversations, MemoryConversationStore } from 'dmg-ui/chat-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
} from 'dmg-ui/example';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { TelegramMessenger, TelegramUpdates } from 'dmg-ui/tg-bot';
import {
  type BotApiCall,
  type BotChatLine,
  MemoryBotApi,
  TestUpdates,
} from '.';

// Формы учебного набора на Telegram: «Запланировать» (создание, семь полей,
// условное поле, шкала рядом) и «Править» (правка с версией и секретом) на
// реальном наборе примера. Ряды, правка на месте, тост предела и содержание
// шагов закрыты `telegram-wizard-story` и снимками `chat-ui` — здесь только
// то, что решает набор: условный шаг, ряд шкалы из его Def, тост неизменной
// правки, журнал без введённого. Код доступа (секрет), введённый текстом,
// беседа просит удалить: `deleteMessage` того же чата и сообщения.

const A = testUuid(1);
const B = testUuid(2);
const CHAT_A = 7350001234;
const BOT = 7350009000;
const ENTRY_POINTS = [{ entry: 'start', via: 'command', key: 'start' }];
const TITLE = 'Хлеб';
/** Введённое человеком: в журнале логгера его быть не должно. */
const TYPED_TITLE = 'Купить редкий хлеб';
const TYPED_REASON = 'Горит срок у проекта';
const TYPED_CODE = 'code-7788';
const PLAN = 'Запланировать';
const EDIT = 'Править';
const HIGH = 'Высокий';
const NEXT = 'След. ▶️';
const SEND = '✅ Отправить';
const OFF = '🚫';
const tmp = useTempDir('dmg-ui-telegram-form-');

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Приложение, сервер, порт Bot API и беседы одного человека — владельца A. */
const world = () => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const context = { bus, logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const dispatch = new ApiAppDispatch(example.api);
  const server = new UiServer({ set: ExampleUiSetDef, dispatch, context });
  const api = new MemoryBotApi();
  const updates = new TestUpdates();
  const messenger = new TelegramMessenger({ api, logger });
  let epoch = 0;
  const conversations = new Conversations({
    app: ExampleDialogUiAppDef,
    codes: exampleCodes({}, ExampleDialogUiAppDef),
    server,
    views: exampleDialogViews(ExampleDialogUiAppDef),
    observer: new MemoryUiObserver(),
    messenger,
    store: new MemoryConversationStore(),
    logger,
    people: async (sender) => (sender === String(CHAT_A) ? A : undefined),
    peers: async (uuid) => (uuid === A ? String(CHAT_A) : undefined),
    callers: example.callers,
    places,
    epochs: () => {
      epoch += 1;
      return `e${String(epoch).padStart(4, '0')}`;
    },
  });
  const telegram = new TelegramUpdates({
    conversations,
    messenger,
    logger,
    entryPoints: ENTRY_POINTS,
    bot: BOT,
  });

  /** Живое место — последнее сообщение чата с нажимаемой кнопкой. */
  const place = (): BotChatLine => {
    const line = api
      .chat(CHAT_A)
      .findLast((l) =>
        l.keyboard.flat().some((button) => 'callback_data' in button),
      );
    if (line === undefined) throw new Error('живого места нет');
    return line;
  };

  return {
    api,
    logger,
    place,
    /** Задача владельца A создана мимо беседы; её `taskId`. */
    create: async (title: string): Promise<string> => {
      const trace = Trace.fromRequest({ requestId: `r-create-${title}` });
      const caller = await example.callers.resolve(A, trace);
      if (!caller.ok) throw new Error('вызывающий не найден');
      const created = await example.api.dispatch(
        TodoModuleDef,
        CreateTaskUcDef.command({ title }),
        caller.value,
        trace,
      );
      if (!created.ok) throw new Error('createTask не исполнен');
      await bus.delivered();
      return created.value.taskId;
    },
    /** Задача поручена B мимо беседы: домен поднял версию записи. */
    assign: async (taskId: string, assigneeId: string): Promise<void> => {
      const trace = Trace.fromRequest({ requestId: `r-assign-${taskId}` });
      const caller = await example.callers.resolve(A, trace);
      if (!caller.ok) throw new Error('вызывающий не найден');
      const assigned = await example.api.dispatch(
        TodoModuleDef,
        AssignTaskUcDef.command({ taskId, assigneeId }),
        caller.value,
        trace,
      );
      if (!assigned.ok) throw new Error('assignTask не исполнен');
      await bus.delivered();
    },
    /** Текст владельца A; итог — `message_id` его сообщения. */
    say: async (text: string): Promise<number> => {
      const update = updates.text(CHAT_A, text);
      await telegram.receive(update);
      return update.message.message_id;
    },
    /** Нажатие кнопки живого места по подписи. */
    press: async (label: string) => {
      const line = place();
      const button = line.keyboard.flat().find((one) => one.text === label);
      if (button === undefined || !('callback_data' in button)) {
        throw new Error(`нет кнопки «${label}» в живом месте`);
      }
      await telegram.receive(
        updates.press(CHAT_A, button.callback_data, line.message_id),
      );
    },
    settle: async () => {
      await bus.delivered();
      await conversations.settled();
    },
    /** Записи журнала порта после `from`. */
    since: (from: number): readonly BotApiCall[] => api.journal.slice(from),
  };
};

type World = ReturnType<typeof world>;

/** Подписи строк клавиатуры сообщения. */
const rows = (line: BotChatLine): string[][] =>
  line.keyboard.map((row) => row.map((button) => button.text));

/** «Шаг N/M» живого места: пусто, если мастера нет. */
const stepOf = (w: World): string =>
  /Шаг \d+\/\d+/.exec(w.place().text)?.[0] ?? '';

/** Владелец A открыл список и начал «Запланировать»: первый шаг — название. */
const atPlan = async (): Promise<World> => {
  const w = world();
  await w.say('/start');
  await w.settle();
  await w.press(PLAN);
  await w.settle();
  return w;
};

/** Владелец A открыл карточку «Хлеб» и начал «Править». */
const atEdit = async (): Promise<World> => {
  const w = world();
  await w.create(TITLE);
  await w.say('/start');
  await w.settle();
  await w.press(TITLE);
  await w.settle();
  await w.press(EDIT);
  await w.settle();
  return w;
};

describe('Telegram — «Запланировать»: условный шаг и шкала', () => {
  test('«Высокий» правит то же сообщение и открывает шаг причины: шагов семь; при «Обычном» — шесть', async () => {
    const w = await atPlan();
    await w.say(TYPED_TITLE);
    await w.settle();
    const { message_id } = w.place();
    const atPriority = stepOf(w);
    const from = w.api.journal.length;

    await w.press(HIGH);
    await w.settle();

    const calls = w.since(from);
    expect(atPriority).toBe('Шаг 2/6');
    expect(stepOf(w)).toBe('Шаг 3/7');
    expect(calls.filter((call) => call.method === 'sendMessage')).toEqual([]);
    expect(
      calls.filter((call) => call.method === 'editMessageText'),
    ).toHaveLength(1);
    expect(w.place().message_id).toBe(message_id);
  });

  test('«Обычный» по умолчанию: «След.» — шаг меток, шаг причины не появляется', async () => {
    const w = await atPlan();
    await w.say(TYPED_TITLE);

    await w.press(NEXT);
    await w.settle();

    expect(stepOf(w)).toBe('Шаг 3/6');
  });

  test('шаг причины: «След.» закрыта 🚫, пока нет текста; текст ведёт к меткам', async () => {
    const w = await atPlan();
    await w.say(TYPED_TITLE);
    await w.press(HIGH);
    await w.settle();

    const before = rows(w.place()).flat();
    await w.say(TYPED_REASON);
    await w.settle();

    expect(before).toContain(`${OFF} ${NEXT}`);
    expect(stepOf(w)).toBe('Шаг 4/7');
  });

  test('шкала трудоёмкости из Def набора — одна строка клавиатуры 1…5, навигация отдельно', async () => {
    const w = await atPlan();
    await w.say(TYPED_TITLE);
    await w.press(NEXT);
    const [first] = rows(w.place())[0] ?? [];
    await w.press(first ?? '');
    await w.press(NEXT);
    await w.press(NEXT);
    await w.settle();

    const keyboard = rows(w.place());

    expect(stepOf(w)).toBe('Шаг 5/6');
    expect(keyboard[0]).toEqual(['1', '2', '3', '4', '5']);
    expect(keyboard).toHaveLength(2);
  });

  test('до отправки: задача создана, экран возвращается правкой места; журнал логгера без введённого названия и причины (ERR-07)', async () => {
    const w = await atPlan();
    await w.say(TYPED_TITLE);
    await w.press(HIGH);
    await w.say(TYPED_REASON);
    const [first] = rows(w.place())[0] ?? [];
    await w.press(first ?? '');
    for (let step = 0; step < 4; step += 1) await w.press(NEXT);
    await w.settle();
    expect(rows(w.place()).flat()).toContain(SEND);

    await w.press(SEND);
    await w.settle();

    expect(w.place().text).toContain(TYPED_TITLE);
    const journal = JSON.stringify(w.logger.records);
    expect(journal).not.toContain(TYPED_TITLE);
    expect(journal).not.toContain(TYPED_REASON);
  });
});

describe('Telegram — устаревшая карточка: конфликт версий и повтор', () => {
  test('«Выполнить» на устаревшей карточке: заметка о свежих данных, карточка жива, повтор выполняет задачу', async () => {
    const w = world();
    const taskId = await w.create(TITLE);
    await w.say('/start');
    await w.settle();
    await w.press(TITLE);
    await w.settle();
    await w.assign(taskId, B);

    await w.press('Выполнить');
    await w.settle();

    expect(w.place().text).toContain(FORM_TEXTS.conflict);
    expect(w.place().text).toContain('Статус: открыта');
    expect(rows(w.place()).flat()).toContain('Выполнить');

    await w.press('Выполнить');
    await w.settle();

    expect(w.place().text).toContain('Статус: выполнена');
  });
});

describe('Telegram — «Править»: версия, неизменная форма, секрет', () => {
  test('первый шаг показывает значение из данных задачи; шагов четыре, без шага причины', async () => {
    const w = await atEdit();

    expect(w.place().text).toContain(`Сейчас: ${TITLE}`);
    expect(stepOf(w)).toBe('Шаг 1/4');
  });

  test('нетронутая форма: на шаге секрета «задано», «✅ Отправить» отключена 🚫; нажатие — тост «Ничего не изменилось» без show_alert, сообщение не правится', async () => {
    const w = await atEdit();
    for (let step = 0; step < 3; step += 1) await w.press(NEXT);
    await w.settle();
    const atSecret = w.place().text;
    await w.press(NEXT);
    await w.settle();
    const summary = rows(w.place()).flat();
    const from = w.api.journal.length;

    await w.press(`${OFF} ${SEND}`);
    await w.settle();

    const calls = w.since(from);
    expect(atSecret).toContain(FORM_TEXTS.secretSet);
    expect(summary).toContain(`${OFF} ${SEND}`);
    expect(calls.map((call) => call.method)).toEqual(['answerCallbackQuery']);
    expect(calls[0]?.params).toMatchObject({ text: FORM_TEXTS.unchanged });
    expect(calls[0]?.params).not.toHaveProperty('show_alert');
  });

  test('код доступа текстом: сообщение человека удалено deleteMessage того же чата и message_id, шаг ушёл к итогу, журнал без кода', async () => {
    const w = await atEdit();
    for (let step = 0; step < 3; step += 1) await w.press(NEXT);
    await w.settle();
    const from = w.api.journal.length;

    const sent = await w.say(TYPED_CODE);
    await w.settle();

    const deletes = w
      .since(from)
      .filter((call) => call.method === 'deleteMessage');
    expect(deletes).toEqual([
      {
        method: 'deleteMessage',
        params: { chat_id: CHAT_A, message_id: sent },
      },
    ]);
    expect(rows(w.place()).flat()).toContain(SEND);
    expect(JSON.stringify(w.logger.records)).not.toContain(TYPED_CODE);
  });

  test('правка названия открывает «✅ Отправить»; отправка возвращает карточку правкой места, журнал без введённого', async () => {
    const w = await atEdit();
    await w.say(TYPED_TITLE);
    for (let step = 0; step < 3; step += 1) await w.press(NEXT);
    await w.settle();

    expect(rows(w.place()).flat()).toContain(SEND);
    await w.press(SEND);
    await w.settle();

    expect(rows(w.place()).flat()).toContain(EDIT);
    expect(JSON.stringify(w.logger.records)).not.toContain(TYPED_TITLE);
  });
});
