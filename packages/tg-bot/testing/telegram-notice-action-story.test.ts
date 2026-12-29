import { describe, expect, test } from 'bun:test';
import { Trace } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CreateTaskUcDef,
  ExampleApp,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import {
  AppChatViews,
  Conversations,
  MemoryConversationStore,
  NotificationPresenter,
  TextBuilder,
} from 'dmg-ui/chat-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TaskAssignedNotificationDef,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import {
  ApiAppDispatch,
  type DeliveredNotification,
  type PersonPlaces,
  UiServer,
} from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { oplogRecords, T0 } from 'dmg-ui/testing/fixtures';
import { TelegramMessenger, TelegramUpdates } from 'dmg-ui/tg-bot';
import * as v from 'valibot';
import { MemoryBotApi, TestUpdates } from '.';

// Действие уведомления на Telegram: кнопка «Выполнить» под сообщением
// уведомления — `callback_data` ссылки беседы, нажатие — прежний сигнал
// `press`, ответ — `answerCallbackQuery` с текстом `reply`, правка сообщения —
// `reply` и заметка действия, выбранная кодом уведомления, двумя строками.
// Правила записи и исполнения закреплены в `chat-ui` и ядре; здесь — только
// проводка «апдейт → UC → ответ на нажатие» на подставном порту Bot API.

const A = testUuid(1);
const CHAT_A = 7350001234;
const BOT = 7350009000;
const tmp = useTempDir('dmg-ui-telegram-notice-action-');

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Приложение, сервер и порт Bot API; один человек — A, у него задача «Хлеб». */
const world = async (
  views: AppChatViews = exampleDialogViews(ExampleDialogUiAppDef),
) => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const context = { bus, logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const api = new MemoryBotApi();
  const updates = new TestUpdates();
  const messenger = new TelegramMessenger({ api, logger });
  const conversations = new Conversations({
    app: ExampleDialogUiAppDef,
    codes: exampleCodes({}, ExampleDialogUiAppDef),
    server: new UiServer({
      set: ExampleUiSetDef,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    views,
    observer: new MemoryUiObserver(),
    messenger,
    store: new MemoryConversationStore(),
    logger,
    people: async (sender) => (sender === String(CHAT_A) ? A : undefined),
    peers: async (uuid) => (uuid === A ? String(CHAT_A) : undefined),
    callers: example.callers,
    places,
  });
  const telegram = new TelegramUpdates({
    conversations,
    messenger,
    logger,
    entryPoints: [{ entry: 'start', via: 'command', key: 'start' }],
    bot: BOT,
  });
  const trace = Trace.fromRequest({ requestId: 'r-outside' });
  const caller = await example.callers.resolve(A, trace);
  if (!caller.ok) throw new Error('вызывающий не найден');
  const created = await example.api.dispatch(
    TodoModuleDef,
    CreateTaskUcDef.command({ title: 'Хлеб' }),
    caller.value,
    trace,
  );
  if (!created.ok) throw new Error('createTask не исполнен');
  const { taskId } = v.parse(v.object({ taskId: v.string() }), created.value);
  const notice: DeliveredNotification = {
    notification: 'exampleUi/todo/taskAssigned',
    recipient: A,
    data: { title: 'Хлеб' },
    links: [{ screen: 'exampleUi/todo/assignedTasks', params: {} }],
    // Готовый `reply` — как его заполняет `UiNotifier` по данным (D-UI-175).
    actions: [
      {
        name: 'complete',
        input: { taskId },
        reply: 'Задача «Хлеб» выполнена.',
      },
    ],
    cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
    trace: Trace.fromEvent({
      eventId: 'e-1',
      correlationId: 'r-assign',
    }).toJSON(),
  };
  return { api, updates, telegram, conversations, notice, taskId };
};

describe('Telegram — действие уведомления', () => {
  test('кнопка действия — callback_data ссылки беседы в ряду над ссылкой; нажатие исполняет UC, правит уведомление текстом reply и заметки, выбранной кодом, двумя строками без кнопок (D-UI-150) и отвечает текстом reply', async () => {
    const w = await world();
    await w.conversations.deliver(w.notice);
    const [sent] = w.api.journal.flatMap((call) =>
      call.method === 'sendMessage' ? [call.params] : [],
    );
    const keyboard = sent?.reply_markup?.inline_keyboard ?? [];

    expect(keyboard.map((row) => row.map((button) => button.text))).toEqual([
      ['Выполнить'],
      ['Назначенные мне'],
    ]);
    const data = keyboard[0]?.[0];
    if (data === undefined || !('callback_data' in data)) {
      throw new Error('у кнопки действия нет callback_data');
    }
    expect(data.callback_data).toMatch(/^[a-z0-9]{1,16}$/);
    expect(
      new TextEncoder().encode(data.callback_data).length,
    ).toBeLessThanOrEqual(64);

    const line = w.api.chat(CHAT_A).at(-1);
    if (line === undefined) throw new Error('уведомления в чате нет');
    const press = w.updates.press(CHAT_A, data.callback_data, line.message_id);
    const mark = w.api.journal.length;
    await w.telegram.receive(press);
    await w.conversations.settled();

    expect(w.api.journal.slice(mark)).toEqual([
      {
        method: 'editMessageText',
        params: {
          chat_id: CHAT_A,
          message_id: line.message_id,
          text: `Задача «Хлеб» выполнена.\n${TaskAssignedNotificationDef.notes.completed.text({ taskUrl: `https://example.org/tasks/${w.taskId}` })}`,
          reply_markup: { inline_keyboard: [] },
          link_preview_options: { is_disabled: true },
        },
      },
      {
        method: 'answerCallbackQuery',
        params: {
          callback_query_id: press.callback_query.id,
          text: 'Задача «Хлеб» выполнена.',
        },
      },
    ]);
    const done = oplogRecords(tmp().path).filter(
      (record) => record.op === 'completeTask',
    );
    expect(done).toHaveLength(1);
  });

  test('кнопка-ссылка уведомления (D-UI-168) — URL-кнопка первым рядом с подписью из Def, под ней ряд действия и ссылка на экран', async () => {
    const w = await world();
    const link = `https://example.org/tasks/${w.taskId}`;
    await w.conversations.deliver({
      ...w.notice,
      outlinks: [{ name: 'details', link }],
    });
    const [sent] = w.api.journal.flatMap((call) =>
      call.method === 'sendMessage' ? [call.params] : [],
    );
    const keyboard = sent?.reply_markup?.inline_keyboard ?? [];

    expect(keyboard.map((row) => row.map((button) => button.text))).toEqual([
      ['Открыть задачу'],
      ['Выполнить'],
      ['Назначенные мне'],
    ]);
    expect(keyboard[0]?.[0]).toEqual({ text: 'Открыть задачу', url: link });
    expect(sent?.text).toBe('Тебе назначена задача: Хлеб');
  });
});

/** Учебная сборка с жирной подписью в уведомлении «назначена задача». */
const labelled = () =>
  AppChatViews.of(
    ExampleDialogUiAppDef,
    exampleDialogViews(ExampleDialogUiAppDef)
      .registries()
      .map((views) =>
        views.module === TodoUiModuleDef
          ? views.over([
              NotificationPresenter.for(
                TaskAssignedNotificationDef,
                ({ title }) =>
                  new TextBuilder()
                    .bold('Задача:')
                    .text(' ')
                    .text(title)
                    .build(),
              ),
            ])
          : views,
      ),
  );

describe('Telegram — уведомление с оформлением', () => {
  test('отправка — entities, разметка из данных буквально; после действия правка без entities', async () => {
    const w = await world(labelled());
    const title = '**x** <b>y</b> [z](https://example.org)';

    await w.conversations.deliver({ ...w.notice, data: { title } });

    const [sent] = w.api.journal.flatMap((call) =>
      call.method === 'sendMessage' ? [call.params] : [],
    );
    expect(sent?.text).toBe(`Задача: ${title}`);
    expect(sent?.entities).toEqual([{ type: 'bold', offset: 0, length: 7 }]);
    expect(sent).not.toHaveProperty('parse_mode');

    const data = sent?.reply_markup?.inline_keyboard[0]?.[0];
    if (data === undefined || !('callback_data' in data)) {
      throw new Error('у кнопки действия нет callback_data');
    }
    const line = w.api.chat(CHAT_A).at(-1);
    if (line === undefined) throw new Error('уведомления в чате нет');
    await w.telegram.receive(
      w.updates.press(CHAT_A, data.callback_data, line.message_id),
    );
    await w.conversations.settled();

    const [edit] = w.api.journal.flatMap((call) =>
      call.method === 'editMessageText' ? [call.params] : [],
    );
    expect(edit).toBeDefined();
    expect(edit).not.toHaveProperty('entities');
  });
});
