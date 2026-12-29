import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import {
  type ConversationSignal,
  ConversationSnapshotSchema,
  Conversations,
  MemoryConversationStore,
  type Message,
  PlainText,
} from 'dmg-ui/chat-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import {
  ApiAppDispatch,
  type PersonPlaces,
  UiNotifier,
  UiServer,
} from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { oplogRecords, T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from './index';

// Сквозной тест сторис на беседе (TST-09 — единственный; бывший
// `ui-two-users.test.ts`): пользователи A и B, учебное приложение во
// временном каталоге, сервер UI, узел бесед на подставном мессенджере и
// уведомитель, чья доставка — сам узел бесед: уведомление приходит в чат
// получателя. Одна сторис — на
// обоих подставных мессенджерах с одними представлениями и кодом экранов.

const A = testUuid(1);
const B = testUuid(2);
const LIST = 'exampleUi/todo/taskList';
const CARD = 'exampleUi/todo/taskCard';
const ASSIGNED = 'exampleUi/todo/assignedTasks';
const MORE = 'Ещё';
const tmp = useTempDir('dmg-ui-conversation-story-');

type Who = { readonly peer: string; readonly sender: string };

const WHO_A: Who = { peer: 'peer-a', sender: 'sender-a' };
const WHO_B: Who = { peer: 'peer-b', sender: 'sender-b' };

const MESSENGERS = [
  ['editing', () => MemoryMessenger.editing()],
  ['windowed', () => MemoryMessenger.windowed(() => T0)],
] as const;

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Снимок экземпляра ядра живого экрана беседы. */
const Instance = v.object({
  address: v.object({ screen: v.string(), params: v.unknown() }),
  state: v.optional(v.unknown()),
  revision: v.number(),
});

/** Видимое содержимое: новое сообщение или правка на месте. */
type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const textOf = (message: Message) => PlainText.of(message.text);

const labelsOf = (message: Message) => message.options.map((o) => o.label);

/** Шина, придерживающая доставку: событие записано, но до подписчиков не дошло. */
class HeldBus extends AwaitingBus {
  private queue: Parameters<AwaitingBus['publish']>[0][] | undefined;

  hold(): void {
    this.queue = [];
  }

  release(): void {
    const queued = this.queue ?? [];
    this.queue = undefined;
    for (const envelope of queued) this.publish(envelope);
  }

  override publish(envelope: Parameters<AwaitingBus['publish']>[0]): void {
    if (this.queue === undefined) super.publish(envelope);
    else this.queue.push(envelope);
  }
}

/** Приложение, сервер, узел бесед и уведомитель с записывающей доставкой. */
const world = (messenger: MemoryMessenger) => {
  const bus = new HeldBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const dispatch = new ApiAppDispatch(example.api);
  const server = new UiServer({ set: ExampleUiSetDef, dispatch, context });
  const codes = exampleCodes({}, ExampleDialogUiAppDef);
  const observer = new MemoryUiObserver();
  const store = new MemoryConversationStore();
  const people = new Map([
    [WHO_A.sender, A],
    [WHO_B.sender, B],
  ]);
  const peerOf = new Map([
    [A, WHO_A.peer],
    [B, WHO_B.peer],
  ]);
  // Id запросов следа по порядку выдачи: номер запроса сигнала — последний
  // выданный после его обработки (один след на сигнал).
  const requests: string[] = [];
  const conversations = new Conversations({
    app: ExampleDialogUiAppDef,
    codes,
    server,
    views: exampleDialogViews(ExampleDialogUiAppDef),
    observer,
    messenger,
    store,
    logger: context.logger,
    people: async (sender) => people.get(sender),
    peers: async (uuid) => peerOf.get(uuid),
    callers: example.callers,
    places,
    requestIds: () => {
      const id = `r-${requests.length + 1}`;
      requests.push(id);
      return id;
    },
  });
  new UiNotifier({
    app: ExampleDialogUiAppDef,
    codes,
    dispatch,
    people: places,
    callers: example.callers,
    delivery: conversations,
    observer,
    context,
  }).start();

  let signals = 0;
  let turns = 0;
  const head = (who: Who) => {
    signals += 1;
    return { id: `s-${signals}`, peer: who.peer, sender: who.sender };
  };

  /** Сигнал обработан и снимок записан; возвращает id запроса его следа. */
  const receive = async (signal: ConversationSignal): Promise<string> => {
    await conversations.receive(signal);
    const request = requests.at(-1);
    if (request === undefined) throw new Error('сигнал без следа');
    return request;
  };

  /** Показы собеседника по порядку: новые сообщения и правки на месте. */
  const shown = (who: Who): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown =>
        (entry.op === 'sent' || entry.op === 'edited') &&
        entry.peer === who.peer,
    );

  const journal = (who: Who) =>
    messenger.journal.filter(
      (entry) =>
        entry.op !== 'community' &&
        entry.op !== 'topic' &&
        entry.peer === who.peer,
    );

  /** Уведомления, дошедшие до собеседника: записи журнала `notify`. */
  const notices = (who: Who): Message[] =>
    messenger.journal.flatMap((entry) =>
      entry.op === 'sent' && entry.via === 'notify' && entry.peer === who.peer
        ? [entry.message]
        : [],
    );

  /** Показы экрана без уведомлений: порядок «показ / уведомление» не закреплён. */
  const screens = (who: Who): Shown[] =>
    shown(who).filter((s) => !(s.op === 'sent' && s.via === 'notify'));

  /** Живое место глазами собеседника — последнее неушедшее сообщение с вариантами. */
  const place = (who: Who): Message => {
    const line = [...messenger.chat(who.peer)]
      .reverse()
      .find((l) => !l.retired && l.message.options.length > 0);
    if (line === undefined) throw new Error('живого места нет');
    return line.message;
  };

  const pressRef = (who: Who, ref: string) => {
    const at = head(who);
    return receive({ ...at, kind: 'press', ref, press: `p-${at.id}` });
  };

  /** «Ещё» живого места — следующая страница вариантов. */
  const turn = async (who: Who): Promise<void> => {
    const more = place(who).options.find((o) => o.label === MORE);
    if (more === undefined) throw new Error('листать некуда');
    turns += 1;
    await pressRef(who, more.ref);
  };

  /** Ссылка варианта `label` живого места; варианты по страницам — листая «Ещё». */
  const reveal = async (who: Who, label: string): Promise<string> => {
    for (let page = 0; page < 8; page += 1) {
      const option = place(who).options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
      if (!labelsOf(place(who)).includes(MORE)) break;
      await turn(who);
    }
    throw new Error(`нет варианта «${label}» в живом месте`);
  };

  /** Подписи всех страниц живого места: «Ещё» по кругу до первой страницы. */
  const everyLabel = async (who: Who): Promise<string[]> => {
    const first = labelsOf(place(who));
    const seen = new Set(first);
    if (!first.includes(MORE)) return [...seen];
    for (let page = 0; page < 8; page += 1) {
      await turn(who);
      const labels = labelsOf(place(who));
      if (labels.join('\n') === first.join('\n')) {
        seen.delete(MORE);
        return [...seen];
      }
      for (const label of labels) seen.add(label);
    }
    throw new Error('страницы живого места не замкнулись');
  };

  /** Реакция на нажатие: текст ответа у мессенджера с ответом, иначе заметка. */
  const reaction = (who: Who): string => {
    if (messenger.capabilities.pressAnswer !== undefined) {
      const last = journal(who).at(-1);
      if (last?.op !== 'answered' || last.text === undefined)
        throw new Error('реакции текстом ответа нет');
      return last.text;
    }
    const line = messenger.chat(who.peer).at(-1);
    if (line === undefined) throw new Error('сообщений нет');
    return textOf(line.message);
  };

  /** Живой экран беседы из снимка в хранилище. */
  const screen = async (who: Who) => {
    const raw = await store.load(who.peer);
    const snapshot = v.parse(ConversationSnapshotSchema, raw);
    return v.parse(Instance, snapshot.screen?.instance);
  };

  const person = (who: Who) => ({
    enter: (entry: string) => receive({ ...head(who), kind: 'enter', entry }),
    say: (text: string) => receive({ ...head(who), kind: 'text', text }),
    press: async (label: string) => pressRef(who, await reveal(who, label)),
    pressRef: (ref: string) => pressRef(who, ref),
    reveal: (label: string) => reveal(who, label),
    everyLabel: () => everyLabel(who),
    place: () => place(who),
    shown: () => shown(who),
    screens: () => screens(who),
    notices: () => notices(who),
    journal: () => journal(who),
    chat: () => messenger.chat(who.peer),
    reaction: () => reaction(who),
    screen: () => screen(who),
  });

  /** Шина доставила, беседы отработали проактивные показы и записали снимки. */
  const settle = async () => {
    await bus.delivered();
    await conversations.settled();
  };

  /** Вызов UC от имени `uuid` мимо беседы — сессия сервера UI. */
  const direct = (uuid: string) =>
    server.session({
      subjectId: uuid,
      resolve: (trace) => example.callers.resolve(uuid, trace),
    });

  return {
    a: person(WHO_A),
    b: person(WHO_B),
    bus,
    settle,
    direct,
    turns: () => turns,
  };
};

const Record = v.object({
  op: v.string(),
  caller: v.object({
    kind: v.string(),
    subjectId: v.optional(v.string()),
  }),
  trace: v.object({
    cause: v.object({ kind: v.string() }),
    correlationId: v.string(),
  }),
  result: v.object({ ok: v.boolean() }),
  events: v.array(v.object({ name: v.string() })),
});

/** Записи лога операций с операцией `op`. */
const records = (op: string) =>
  oplogRecords(tmp().path)
    .map((r) => v.parse(Record, r))
    .filter((r) => r.op === op);

describe.each(MESSENGERS)('сторис на беседе (%s)', (name, make) => {
  const editing = name === 'editing';

  test('сторис на беседе: задачи A, поручение B, перечитывание и уведомления от имени B', async () => {
    const w = world(make());
    const { a, b } = w;

    // 0. B открывает свой список «Мои задачи» — пусто.
    const startOfB = await b.enter('start');
    const listOfB = await b.screen();
    expect(listOfB.address).toEqual({ screen: LIST, params: { page: 0 } });
    expect(b.chat()).toHaveLength(1);
    const journalOfB = b.journal().length;

    // 2. A: «Мои задачи»; свободный текст — основное действие `create`, выход
    // `created`, затем снова вход `start`.
    await a.enter('start');
    await a.say('Хлеб');
    await w.settle();
    expect(
      a.shown().some((s) => textOf(s.message).includes('Задача создана')),
    ).toBe(true);
    expect((await a.screen()).address).toEqual({
      screen: LIST,
      params: { page: 0 },
    });

    // Событие `created` субъекта A список B не перечитывает: ревизия прежняя,
    // беседа B не тронута (две личности).
    expect((await b.screen()).revision).toBe(listOfB.revision);
    expect(b.journal()).toHaveLength(journalOfB);

    // 1. B открывает «Назначенные мне» — пусто; список B закрыт.
    const assignedOfB = await b.enter('assigned');
    expect((await b.screen()).address).toEqual({
      screen: ASSIGNED,
      params: {},
    });
    expect(b.chat()).toHaveLength(2);

    // 3. Ещё две задачи: на странице две, есть «Дальше».
    await a.say('Молоко');
    await a.say('Сыр');
    await w.settle();
    expect(await a.everyLabel()).toContain('Дальше');

    // 4. «Дальше» — вторая страница; старая ссылка — экран уже закрыт.
    const next = await a.reveal('Дальше');
    await a.pressRef(next);
    expect((await a.screen()).address).toEqual({
      screen: LIST,
      params: { page: 1 },
    });
    expect(textOf(a.place())).toContain('Сыр');
    await a.pressRef(next);
    expect(a.reaction()).toContain('Эта кнопка устарела');

    // 5. Листание назад — первая страница.
    await a.press(TaskListScreenDef.actions.prev.label);
    expect((await a.screen()).address).toEqual({
      screen: LIST,
      params: { page: 0 },
    });

    // 6. Локальное действие: выбор двух задач вариантами поля.
    await a.press('Отметить задачу');
    await a.say('Хлеб');
    await a.press('Отметить задачу');
    await a.say('Молоко');
    expect((await a.screen()).state).toEqual({
      selected: [expect.any(String), expect.any(String)],
    });

    // 7. «Выполнить выбранные» — подтверждение, «Да» — `completeTasks`;
    // список на месте с заметкой экрана: перечитывание по своему событию
    // вид не меняет и заметку не затирает (D-UI-175).
    await a.press('Выполнить выбранные');
    expect(labelsOf(a.place())).toEqual(expect.arrayContaining(['Да', 'Нет']));
    await a.press('Да');
    await w.settle();
    expect(records('completeTasks')).toMatchObject([
      { result: { ok: true }, events: [{}, {}] },
    ]);
    expect(textOf(a.place())).toStartWith('Выполнено задач: 2.');
    const afterAll = await a.everyLabel();
    expect(afterAll).not.toContain('Выполнить выбранные');
    expect(afterAll).toContain('🚫 Выполнить выбранные');

    // 8. Карточка «Сыр»; «Назначить» — текстовый ввод исполнителя B.
    await a.press('Сыр');
    expect((await a.screen()).address.screen).toBe(CARD);
    await a.press('Назначить');
    await a.say(B);
    await w.settle();

    // 9. У B — проактивный показ живого экрана и уведомление в чате; карточку
    // A событие назначения не перечитало. Показов экрана три: список,
    // «Назначенные мне», проактивный; форма (правка или новое сообщение) и
    // порядок относительно уведомления не закрепляются — проверяется набор
    // видимого.
    const screensB = b.screens();
    expect(screensB).toHaveLength(3);
    const proactive = screensB.at(-1);
    if (proactive === undefined) throw new Error('показов экрана нет');
    expect(textOf(proactive.message)).toContain('Сыр');
    const [assigned, ...restB] = b.notices();
    if (assigned === undefined) throw new Error('уведомления в чате B нет');
    expect(restB).toEqual([]);
    // Ссылка на задачу (D-UI-168): у `editing` — кнопкой-ссылкой, у
    // `windowed` (кнопок-ссылок нет) — строкой в конце текста.
    const details = 'Открыть задачу';
    expect(textOf(assigned)).toBe(
      editing
        ? `${TaskAssignedNotificationDef.label}: Сыр`
        : `${TaskAssignedNotificationDef.label}: Сыр\n\n${details}`,
    );
    expect(labelsOf(assigned)).toEqual(['Выполнить', 'Назначенные мне']);
    expect(assigned.links?.map((link) => link.label)).toEqual(
      editing ? [details] : undefined,
    );
    expect(
      b.chat().some((line) => textOf(line.message).includes('Тебе назначена')),
    ).toBe(true);
    expect((await a.screen()).revision).toBe(2);

    // 10. A выполняет задачу на карточке: действие стало недоступным, B
    // получил «Поручение выполнено» (получатель — из `getTaskAssignee`).
    await a.press('Выполнить');
    await w.settle();
    const afterDone = await a.everyLabel();
    expect(afterDone).not.toContain('Выполнить');
    expect(afterDone).toContain('🚫 Выполнить');
    expect(b.notices().map((n) => textOf(n))).toEqual([
      textOf(assigned),
      `${TaskCompletedNotificationDef.label}: Сыр`,
    ]);
    expect(b.notices().map(labelsOf)).toEqual([
      ['Выполнить', 'Назначенные мне'],
      ['📋 Остальные мои задачи'],
    ]);

    // Лог операций: B читает от своего имени по событию с цепочкой запроса A;
    // A перечитывает свой список по своему событию;
    // получатель — запрос системы; `listTasks` B звал только запросом открытия
    // своего списка (шаг 0), по событию A — ни разу.
    const [assign] = records('assignTask');
    expect(assign?.trace.correlationId).toMatch(/^r-/);
    const readsB = records('listAssignedTasks')
      .filter((r) => r.caller.subjectId === B)
      .map((r) => `${r.trace.cause.kind}:${r.trace.correlationId}`);
    const [complete] = records('completeTask');
    // Ровно: открытие «Назначенных мне» (запрос сигнала входа B), перечитывание
    // по назначению и чтение уведомления «назначена» — цепочка назначения A,
    // чтение уведомления «выполнено» — цепочка выполнения A.
    expect(readsB.toSorted()).toEqual(
      [
        `request:${assignedOfB}`,
        `event:${assign?.trace.correlationId}`,
        `event:${assign?.trace.correlationId}`,
        `event:${complete?.trace.correlationId}`,
      ].toSorted(),
    );
    // Свой экран перечитан своим событием: список A — по выполнению выбранных.
    const [completeMany] = records('completeTasks');
    expect(
      records('listTasks')
        .filter((r) => r.caller.subjectId === A)
        .map((r) => `${r.trace.cause.kind}:${r.trace.correlationId}`),
    ).toContain(`event:${completeMany?.trace.correlationId}`);
    const assignee = records('getTaskAssignee');
    expect(assignee.length).toBeGreaterThan(0);
    expect(assignee.every((r) => r.caller.kind === 'system')).toBe(true);
    expect(
      records('listTasks')
        .filter((r) => r.caller.subjectId === B)
        .map((r) => `${r.trace.cause.kind}:${r.trace.correlationId}`),
    ).toEqual([`request:${startOfB}`]);

    // Ревизии и уведомления: события A экран B не перечитывали (кроме
    // назначения), у A уведомлений нет, у B — ровно два.
    expect((await b.screen()).revision).toBe(2);
    expect(a.notices()).toEqual([]);
    expect(b.notices()).toHaveLength(2);
    // «Ещё» листается только у мессенджера с тремя вариантами.
    if (editing) expect(w.turns()).toBe(0);
    else expect(w.turns()).toBeGreaterThan(0);
  });
  test('раздел профиля от модуля задач: показ, «Выполнить все», заметка', async () => {
    const w = world(make());
    const { a } = w;
    const SECTION = '✅ Выполнить все';

    // A создаёт две задачи: свободный текст — основное действие списка.
    await a.enter('start');
    await a.say('Хлеб');
    await a.say('Молоко');
    await w.settle();

    // «Мой профиль» из меню: раздел модуля задач абзацем — заголовок,
    // сведения и «подпись — что будет»; вариант — кнопка с подписью варианта.
    await a.enter('menu');
    await a.press('Мой профиль');
    expect(textOf(a.place())).toContain(
      [
        '📋 Мои задачи',
        'Открытых задач: 2',
        `${SECTION} — отметит выполненными открытые задачи: 2`,
      ].join('\n'),
    );
    expect(await a.everyLabel()).toContain(SECTION);

    // «Выполнить все» — подтверждение, «Да» — `completeTasks` владельца
    // раздела; профиль на месте с заметкой вклада, раздела больше нет.
    await a.press(SECTION);
    expect(labelsOf(a.place())).toEqual(expect.arrayContaining(['Да', 'Нет']));
    await a.press('Да');
    await w.settle();
    expect(records('completeTasks')).toMatchObject([
      { result: { ok: true }, events: [{}, {}] },
    ]);
    expect(textOf(a.place())).toStartWith('✅ Выполнено задач: 2');
    expect(textOf(a.place())).not.toContain('📋 Мои задачи');
    expect(await a.everyLabel()).not.toContain(SECTION);
  });

  const SECTION = '✅ Выполнить все';
  const STALE = 'ℹ️ Часть задач уже выполнена — раздел обновлён.';

  /**
   * Профиль A с задачей «Сыр», нажато «Выполнить все», вопрос без ответа;
   * задачу выполнили мимо беседы. `yes` — ссылка «Да» этого вопроса.
   */
  const confirmingDone = async (held: boolean) => {
    const w = world(make());
    const { a } = w;
    await a.enter('start');
    await a.say('Сыр');
    await w.settle();
    await a.enter('menu');
    await a.press('Мой профиль');
    await a.press(SECTION);
    const yes = await a.reveal('Да');
    const session = w.direct(A);
    const listed = await session.call({
      module: 'todo',
      uc: 'listTasks',
      input: {},
      requestId: 'r-race-list',
    });
    const open = v.parse(
      v.array(v.object({ uuid: v.string() })),
      listed.ok ? listed.value : [],
    );
    if (held) w.bus.hold();
    await session.call({
      module: 'todo',
      uc: 'completeTasks',
      input: { taskIds: open.map((t) => t.uuid) },
      requestId: 'r-race-complete',
    });
    return { w, a, yes };
  };

  /** Вызовы `completeTasks`, дошедшие мимо и из беседы. */
  const completions = () => records('completeTasks').map((r) => r.result.ok);

  test('раздел задач выполнен мимо, событие дошло: профиль обновился сам, прежнее «Да» ничего не выполняет', async () => {
    const { w, a, yes } = await confirmingDone(false);

    await w.settle();

    expect(textOf(a.place())).not.toContain('📋 Мои задачи');
    await a.pressRef(yes);
    await w.settle();
    expect(completions()).toEqual([true]);
    expect(textOf(a.place())).not.toContain('📋 Мои задачи');
  });

  test('раздел задач выполнен мимо, событие ещё не дошло: «Да» даёт заметку отказа вклада', async () => {
    const { w, a, yes } = await confirmingDone(true);

    await a.pressRef(yes);
    w.bus.release();
    await w.settle();

    expect(textOf(a.place())).toStartWith(STALE);
    expect(textOf(a.place())).not.toContain('📋 Мои задачи');
  });

  test('профиль перечитывается по событию задач владельца; чужое событие его не трогает', async () => {
    const w = world(make());
    const { a, b } = w;
    await a.enter('menu');
    await a.press('Мой профиль');
    const create = (uuid: string, title: string) =>
      w.direct(uuid).call({
        module: 'todo',
        uc: 'createTask',
        input: { title },
        requestId: `r-${title}`,
      });
    const before = a.screens().length;

    await create(B, 'Чужая');
    await w.settle();
    expect(a.screens()).toHaveLength(before);

    await create(A, 'Своя');
    await w.settle();
    expect(textOf(a.place())).toContain('Открытых задач: 1');
    // Раздел без `refresh` — на месте, как был.
    expect(textOf(a.place())).toContain('👤 Учётная запись');
    expect(b.screens()).toEqual([]);
  });

  test('событие раздела во время ввода формы другого раздела: ввод не теряется, задача добавлена', async () => {
    const w = world(make());
    const { a } = w;
    // Раздел задач есть, только пока есть открытые задачи.
    await a.enter('start');
    await a.say('Хлеб');
    await w.settle();
    await a.enter('menu');
    await a.press('Мой профиль');
    await a.press('➕ Добавить задачу');

    await w.direct(A).call({
      module: 'todo',
      uc: 'createTask',
      input: { title: 'Мимо' },
      requestId: 'r-aside',
    });
    await w.settle();
    await a.say('Сыр');
    await w.settle();

    // Первая отправка: форма обновлена, введённое осталось, UC не позван.
    expect(records('createTask')).toHaveLength(2);
    expect(a.chat().map((line) => textOf(line.message))).toContainEqual(
      expect.stringContaining('Данные изменились'),
    );
    expect(textOf(a.place())).toContain('Сейчас: Сыр');

    await a.press('След. ▶️');
    await w.settle();

    expect(records('createTask').map((r) => r.result.ok)).toEqual([
      true,
      true,
      true,
    ]);
    expect(textOf(a.place())).toStartWith('✅ Задача добавлена');
    expect(textOf(a.place())).toContain('Открытых задач: 3');
  });

  test('разделы профиля: ввод «Добавить задачу» — заметка и раздел обновлён; переход «Карточка» — карточка владельца', async () => {
    const w = world(make());
    const { a } = w;
    const ADD = '➕ Добавить задачу';
    const CARD_VARIANT = '👤 Карточка';

    await a.enter('start');
    await a.say('Хлеб');
    await w.settle();

    // Профиль: раздел задач, затем раздел учётной записи (порядок ключей
    // набора); у каждого варианта — «подпись — что будет», ссылка
    // «Страница» — кнопкой-ссылкой или текстом, а не вариантом.
    await a.enter('menu');
    await a.press('Мой профиль');
    const shown = textOf(a.place());
    expect(shown).toContain(
      [
        '📋 Мои задачи',
        'Открытых задач: 1',
        '✅ Выполнить все — отметит выполненными открытые задачи: 1',
        `${ADD} — добавит задачу в твой список`,
      ].join('\n'),
    );
    expect(shown).toContain(
      [
        '👤 Учётная запись',
        `${CARD_VARIANT} — откроет карточку учётной записи`,
        '🔗 Страница — откроет страницу пользователя',
      ].join('\n'),
    );
    expect(await a.everyLabel()).toEqual(
      expect.arrayContaining([ADD, CARD_VARIANT]),
    );
    expect(await a.everyLabel()).not.toContain('🔗 Страница');
    // Ссылка — кнопкой-ссылкой, у мессенджера без них — в тексте (D-UI-142).
    const page = {
      label: '🔗 Страница',
      url: `https://example.org/users/${A}`,
    };
    if (editing) expect(a.place().links ?? []).toContainEqual(page);
    else expect(JSON.stringify(a.place().text)).toContain(page.url);

    // «Добавить задачу» — мастер спрашивает название; ответ — `createTask`
    // владельца, профиль на месте с заметкой вклада, в разделе две задачи.
    await a.press(ADD);
    await a.say('Сыр');
    await w.settle();
    expect(records('createTask').at(-1)).toMatchObject({
      result: { ok: true },
    });
    expect(textOf(a.place())).toStartWith('✅ Задача добавлена');
    expect(textOf(a.place())).toContain('Открытых задач: 2');

    // «Карточка» — переход на карточку владельца (сторис модуля
    // пользователей), UC не зовётся.
    await a.press(CARD_VARIANT);
    expect((await a.screen()).address).toEqual({
      screen: 'exampleUi/users/userCard',
      params: { userId: A },
    });
  });
});
