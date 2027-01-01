import { describe, expect, spyOn, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, Trace, UseCaseDef } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleApp,
  type ExampleUser,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { type AnyUiAppDef, UiAppDef } from 'dmg-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TaskCardScreenDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import {
  ApiAppDispatch,
  type DeliveredNotification,
  type PersonPlaces,
  type UcDispatch,
  type UcRequest,
  UiServer,
} from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { oplogRecords, T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { PRODUCT_HELP_TEXTS } from '../../testing/help-texts.fixture';
import { PlainText } from '../message/plain-text';
import type { OptionLimits } from '../messenger/messenger.types';
import { Conversation } from './conversation';
import {
  CONVERSATION_TEXTS,
  MAX_PEER_LENGTH,
  MAX_PERSON_LENGTH,
} from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
  ConversationsSpec,
  ConversationTextOverrides,
} from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import type { ConversationStore } from './conversation-store.types';
import { Conversations } from './conversations';
import type { HelpTexts } from './help-deck.types';
import { MemoryConversationStore } from './memory-conversation-store';

// Узел бесед одного приложения мессенджера: личность отправителя, снимок в
// хранилище и восстановление после перезапуска, пределы сигналов и бесед в
// памяти, лог без данных собеседника. Мир — учебное приложение во временном
// каталоге за сервером UI; «перезапуск» — новый узел и новый подставной
// мессенджер на том же хранилище и том же сервере.

const A = testUuid(1);
const B = testUuid(2);
const WHO_A = { peer: 'peer-a', sender: 'sender-a' } as const;
const WHO_B = { peer: 'peer-b', sender: 'sender-b' } as const;
const tmp = useTempDir('dmg-ui-conversations-');

type Who = { readonly peer: string; readonly sender: string };

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Бэкенд вызова с задержкой одного UC по имени — до `release` теста. */
class GatedDispatch implements UcDispatch<ExampleUser> {
  private gate:
    | { readonly uc: string; readonly reached: () => void; open: Promise<void> }
    | undefined;

  /** Вызовы этого UC не отвечают. */
  private mute: string | undefined;

  constructor(private readonly inner: UcDispatch<ExampleUser>) {}

  silent(uc: string): void {
    this.mute = uc;
  }

  /** Следующий вызов `uc` ждёт `release`; `reached` — вызов дошёл до бэкенда. */
  hold(uc: string) {
    const reached = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.gate = { uc, reached: reached.resolve, open: open.promise };
    return { reached: reached.promise, release: open.resolve };
  }

  async dispatch(request: UcRequest<ExampleUser>) {
    if (request.uc.name === this.mute) {
      return err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      );
    }
    const gate = this.gate;
    if (gate !== undefined && gate.uc === request.uc.name) {
      this.gate = undefined;
      gate.reached();
      await gate.open;
    }
    return this.inner.dispatch(request);
  }
}

/** Приложение примера со входом на карточку задачи `taskId`. */
const cardApp = (taskId: string): AnyUiAppDef =>
  UiAppDef.define({
    name: 'exampleDialogCard',
    label: 'Пример с карточкой',
    description: 'Учебное приложение со входом на карточку задачи.',
    set: ExampleUiSetDef,
    channel: ExampleDialogUiAppDef.channel,
    stories: [],
    entries: {
      start: {
        label: 'Мои задачи',
        description: 'Список своих задач с начала.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
      card: {
        label: 'Задача',
        description: 'Карточка задачи.',
        address: TaskCardScreenDef.at({ taskId }),
      },
    },
  });

type NodeOptions = {
  readonly app?: AnyUiAppDef;
  readonly codes?: ConversationsSpec<ExampleUser>['codes'];
  readonly views?: ConversationsSpec<ExampleUser>['views'];
  readonly messenger?: MemoryMessenger;
  readonly store?: ConversationStore;
  readonly limit?: number;
  readonly home?: string;
  readonly people?: (sender: string) => Promise<string | undefined>;
  readonly peers?: (person: string) => Promise<string | undefined>;
  readonly places?: PersonPlaces;
  readonly callers?: ConversationsSpec<ExampleUser>['callers'];
  readonly epochs?: () => string;
  readonly texts?: ConversationTextOverrides;
  readonly after?: ConversationsSpec<ExampleUser>['after'];
  readonly quiet?: ConversationsSpec<ExampleUser>['quiet'];
};

const world = () => {
  const bus = new AwaitingBus();
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { bus, logger: new MemoryLogger(), clock: () => T0 },
  );
  const gate = new GatedDispatch(new ApiAppDispatch(example.api));
  const server = new UiServer({
    set: ExampleUiSetDef,
    dispatch: gate,
    context: { bus, logger: new MemoryLogger() },
  });
  const store = new MemoryConversationStore();
  const people = new Map<string, string>([
    [WHO_A.sender, A],
    [WHO_B.sender, B],
  ]);
  // Эпохи ссылок — одна последовательность на мир: каждое воплощение любой
  // беседы любого узла берёт следующую, как случайные.
  let epoch = 0;
  const epochs = () => {
    epoch += 1;
    return `e${String(epoch).padStart(4, '0')}`;
  };

  const peers = new Map<string, string>([
    [A, WHO_A.peer],
    [B, WHO_B.peer],
  ]);

  /** Узел бесед; новый узел на том же хранилище — «перезапуск». */
  const node = (options: NodeOptions = {}) => {
    const messenger = options.messenger ?? MemoryMessenger.editing();
    const logger = new MemoryLogger();
    const conversations = new Conversations({
      app: options.app ?? ExampleDialogUiAppDef,
      codes:
        options.codes ?? exampleCodes({}, options.app ?? ExampleDialogUiAppDef),
      server,
      views:
        options.views ??
        exampleDialogViews(options.app ?? ExampleDialogUiAppDef),
      observer: new MemoryUiObserver(),
      messenger,
      store: options.store ?? store,
      logger,
      people: options.people ?? (async (sender: string) => people.get(sender)),
      peers: options.peers ?? (async (person: string) => peers.get(person)),
      callers: options.callers ?? example.callers,
      places: options.places ?? places,
      ...(options.home === undefined ? {} : { home: options.home }),
      ...(options.limit === undefined ? {} : { limit: options.limit }),
      epochs: options.epochs ?? epochs,
      ...(options.texts === undefined ? {} : { texts: options.texts }),
      ...(options.after === undefined ? {} : { after: options.after }),
      ...(options.quiet === undefined ? {} : { quiet: options.quiet }),
    });
    return { conversations, messenger, logger };
  };

  // У каждого запроса мимо беседы свой requestId: повтор платформа отсеивает.
  let requests = 0;
  /** Вызывающий `uuid` и след запроса мимо беседы: события идут по шине. */
  const outside = async (uuid: string) => {
    requests += 1;
    const trace = Trace.fromRequest({ requestId: `r-api-${requests}` });
    const caller = await example.callers.resolve(uuid, trace);
    if (!caller.ok) throw new Error('вызывающий не найден');
    return { caller: caller.value, trace };
  };

  const create = async (title: string, uuid = A): Promise<string> => {
    const { caller, trace } = await outside(uuid);
    const result = await example.api.dispatchByName(
      'todo',
      UseCaseDef.commandOf(CreateTaskUcDef, { title }),
      caller,
      trace,
    );
    if (!result.ok) throw new Error('createTask не исполнен');
    return v.parse(v.object({ taskId: v.string() }), result.value).taskId;
  };

  const complete = async (taskId: string): Promise<void> => {
    const { caller, trace } = await outside(A);
    const result = await example.api.dispatchByName(
      'todo',
      UseCaseDef.commandOf(CompleteTaskUcDef, { taskId }),
      caller,
      trace,
    );
    if (!result.ok) throw new Error('completeTask не исполнен');
  };

  let ids = 0;
  const head = (who: Who, id?: string) => {
    ids += 1;
    return { id: id ?? `sig-${ids}`, peer: who.peer, sender: who.sender };
  };
  const signals = {
    enter: (entry: string, who: Who = WHO_A): ConversationSignal => ({
      ...head(who),
      kind: 'enter',
      entry,
    }),
    press: (
      ref: string,
      press: string,
      who: Who = WHO_A,
    ): ConversationSignal => ({ ...head(who), kind: 'press', ref, press }),
    text: (text: string, who: Who = WHO_A): ConversationSignal => ({
      ...head(who),
      kind: 'text',
      text,
    }),
    cancel: (who: Who = WHO_A): ConversationSignal => ({
      ...head(who),
      kind: 'cancel',
    }),
  };

  return {
    bus,
    gate,
    store,
    example,
    people,
    peers,
    node,
    create,
    complete,
    signals,
  };
};

type Sent = Extract<MessengerEntry, { op: 'sent' }>;

const sent = (messenger: MemoryMessenger, peer: string = WHO_A.peer): Sent[] =>
  messenger.journal.filter(
    (entry): entry is Sent => entry.op === 'sent' && entry.peer === peer,
  );

/** Видимое содержимое: новое сообщение или правка на месте. */
type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Показы собеседника по порядку: новые сообщения и правки на месте. */
const visible = (
  messenger: MemoryMessenger,
  peer: string = WHO_A.peer,
): Shown[] =>
  messenger.journal.filter(
    (entry): entry is Shown =>
      (entry.op === 'sent' || entry.op === 'edited') && entry.peer === peer,
  );

const text = (entry: Shown) => PlainText.of(entry.message.text);

/** Текст последнего показа: нового сообщения или правки на месте. */
const lastText = (
  messenger: MemoryMessenger,
  peer: string = WHO_A.peer,
): string => {
  const entry = visible(messenger, peer).at(-1);
  if (entry === undefined) throw new Error('сообщений нет');
  return text(entry);
};

/** Ссылка варианта `label` из самого свежего показа, где он есть. */
const refOf = (messenger: MemoryMessenger, label: string): string => {
  for (const entry of [...visible(messenger)].reverse()) {
    const option = entry.message.options.find((o) => o.label === label);
    if (option !== undefined) return option.ref;
  }
  throw new Error(`нет варианта «${label}»`);
};

const refsOf = (messenger: MemoryMessenger, peer: string = WHO_A.peer) =>
  sent(messenger, peer).flatMap((entry) =>
    entry.message.options.map((o) => o.ref),
  );

const answered = (messenger: MemoryMessenger) =>
  messenger.journal.flatMap((entry) =>
    entry.op === 'answered' ? [entry.press] : [],
  );

/** Сообщения, дошедшие собеседнику по `notify`. */
const notices = (messenger: MemoryMessenger, peer: string = WHO_A.peer) =>
  sent(messenger, peer).filter((entry) => entry.via === 'notify');

/** Уведомление «назначена задача» получателю `recipient` по событию `eventId`; `over` подменяет поля. */
const assigned = (
  recipient: string,
  eventId: string,
  over: Partial<DeliveredNotification> = {},
): DeliveredNotification => ({
  notification: 'exampleUi/todo/taskAssigned',
  recipient,
  data: { title: 'Сыр' },
  links: [{ screen: 'exampleUi/todo/assignedTasks', params: {} }],
  actions: [],
  cause: { event: TaskEvents.assigned.name, eventId },
  trace: Trace.fromEvent({ eventId, correlationId: 'r-assign' }).toJSON(),
  ...over,
});

const snapshotOf = async (
  store: ConversationStore,
  peer: string = WHO_A.peer,
): Promise<ConversationSnapshot> =>
  v.parse(ConversationSnapshotSchema, await store.load(peer));

const Instance = v.object({
  address: v.unknown(),
  state: v.unknown(),
  revision: v.number(),
});

const Record = v.object({
  op: v.string(),
  result: v.object({ ok: v.boolean() }),
});

const records = (op: string) =>
  oplogRecords(tmp().path)
    .map((r) => v.parse(Record, r))
    .filter((r) => r.op === op);

/** Мир с задачей «Хлеб» и приложением со входом на её карточку. */
const breadWorld = async () => {
  const w = world();
  const bread = await w.create('Хлеб');
  await w.bus.delivered();
  return { ...w, bread, app: cardApp(bread) };
};

describe('Conversations — сохранить, перезапуск, восстановить', () => {
  test('круг «сохранить — перезапуск — восстановить»: тот же экран и состояние', async () => {
    const w = world();
    await w.create('Хлеб');
    await w.create('Молоко');
    await w.create('Сыр');
    await w.bus.delivered();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.receive(
      w.signals.press(refOf(first.messenger, 'Дальше'), 'p-next'),
    );
    const before = lastText(first.messenger);
    const saved = await snapshotOf(w.store);
    await first.conversations.close();

    const second = w.node();
    await second.conversations.receive(w.signals.cancel());

    expect(before).toContain('Сыр');
    expect(before).not.toContain('Хлеб');
    expect(sent(second.messenger).map(text)).toEqual([before]);
    const was = v.parse(Instance, saved.screen?.instance);
    const now = v.parse(Instance, (await snapshotOf(w.store)).screen?.instance);
    expect(now).toEqual({
      address: was.address,
      state: was.state,
      revision: was.revision + 1,
    });
    expect(saved.person).toBe(A);
  });

  test('после перезапуска нажатие на прежнем экране, вид не изменился, — действие исполнено сразу', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = refOf(first.messenger, 'Выполнить');
    await first.conversations.close();

    const second = w.node({ app: w.app });
    await second.conversations.receive(w.signals.press(done, 'p-done'));
    await w.bus.delivered();
    await second.conversations.settled();

    expect(records('completeTask')).toMatchObject([{ result: { ok: true } }]);
    const texts = sent(second.messenger).map(text);
    expect(texts[0]).toContain('Статус: выполнена');
    expect(texts.some((t) => t.includes('Экран обновился'))).toBe(false);
    expect(answered(second.messenger)).toEqual(['p-done']);
  });

  test('после перезапуска вид изменился — экран обновлён с пометкой «Экран обновился», UC не вызван', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = refOf(first.messenger, 'Выполнить');
    await first.conversations.close();
    await w.complete(w.bread);
    await w.bus.delivered();

    const second = w.node({ app: w.app });
    await second.conversations.receive(w.signals.press(done, 'p-done'));

    // Единственный completeTask — тот, что мимо беседы.
    expect(records('completeTask')).toHaveLength(1);
    const [shown] = sent(second.messenger).map(text);
    expect(shown).toStartWith('Экран обновился.');
    expect(shown).toContain('Статус: выполнена');
    expect(answered(second.messenger)).toEqual(['p-done']);
  });

  test('после перезапуска действия у экрана нет (ушло выпуском) — «Эта кнопка устарела.», без записи error в логе узла, UC не вызван (R-43)', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = refOf(first.messenger, 'Выполнить');
    await first.conversations.close();
    const saved = await snapshotOf(w.store);
    w.store.put(WHO_A.peer, {
      ...saved,
      refs: saved.refs.map((entry) =>
        entry.ref === done && entry.kind === 'action'
          ? { ...entry, action: 'approve' }
          : entry,
      ),
    });

    const second = w.node({ app: w.app });
    await second.conversations.receive(w.signals.press(done, 'p-done'));

    expect(records('completeTask')).toEqual([]);
    expect(
      second.messenger.journal.filter((entry) => entry.op === 'answered'),
    ).toMatchObject([{ press: 'p-done', text: 'Эта кнопка устарела.' }]);
    expect(second.logger.records.filter((r) => r.level === 'error')).toEqual(
      [],
    );
  });

  test('ссылки после перезапуска не совпадают ни с одной выданной до него', async () => {
    const w = world();
    await w.create('Хлеб');
    await w.bus.delivered();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.receive(w.signals.cancel());
    const before = refsOf(first.messenger);
    await first.conversations.close();

    const second = w.node();
    await second.conversations.receive(w.signals.cancel());
    await second.conversations.receive(w.signals.enter('start'));
    const after = refsOf(second.messenger);

    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    expect(after.filter((ref) => before.includes(ref))).toEqual([]);
    for (const ref of after) expect(ref).toMatch(/^[a-z0-9]{1,16}$/);
  });

  test('повтор сигнала после перезапуска отсеян — id в снимке', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = w.signals.press(refOf(first.messenger, 'Выполнить'), 'p-1');
    await first.conversations.receive(done);
    await w.bus.delivered();
    await first.conversations.settled();
    await first.conversations.close();

    const second = w.node({ app: w.app });
    await second.conversations.receive(done);

    expect(records('completeTask')).toHaveLength(1);
    expect(second.messenger.journal).toEqual([]);
  });

  test('мусор в хранилище — новая беседа, warn без данных, без броска', async () => {
    const w = world();
    w.store.put(WHO_A.peer, { version: 2, person: A, refs: 'мусор' });
    const node = w.node();

    await node.conversations.receive(w.signals.enter('start'));

    expect(lastText(node.messenger)).toContain('Мои задачи');
    expect(node.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing' },
      },
    ]);
    expect((await snapshotOf(w.store)).person).toBe(A);
  });

  test('экран снимка не восстановлен — заметка и вход start; нажатие прежней ссылки не исполнено', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = refOf(first.messenger, 'Выполнить');
    await first.conversations.close();
    const saved = await snapshotOf(w.store);
    if (saved.screen === undefined) throw new Error('в снимке нет экрана');
    w.store.put(WHO_A.peer, {
      ...saved,
      screen: {
        ...saved.screen,
        instance: {
          address: { screen: 'x/y/z', params: {} },
          state: null,
          revision: 1,
        },
      },
    });

    const second = w.node({ app: w.app });
    await second.conversations.receive(w.signals.press(done, 'p-done'));

    const texts = sent(second.messenger).map(text);
    expect(texts[0]).toBe('Прежний экран не восстановлен — начнём сначала.');
    expect(texts[1]).toContain('Мои задачи');
    expect(texts).toHaveLength(2);
    expect(records('completeTask')).toEqual([]);
    expect(answered(second.messenger)).toEqual(['p-done']);
  });
});

describe('Conversations — личность отправителя', () => {
  test('отправитель без личности — сигнал не исполнен, на нажатие ответ, warn без данных', async () => {
    const w = world();
    const node = w.node();
    const stranger = { peer: 'peer-x', sender: 'sender-x' };

    await node.conversations.receive(
      w.signals.press('e00011', 'p-x', stranger),
    );

    expect(node.messenger.journal).toEqual([
      { op: 'answered', peer: 'peer-x', press: 'p-x' },
    ]);
    expect(node.logger.records).toMatchObject([
      {
        level: 'warn',
        source: 'chat-ui',
        meta: { messenger: 'memory-editing', kind: 'press' },
      },
    ]);
    expect(await w.store.load('peer-x')).toBeUndefined();
  });

  test('личность сигнала не владелец беседы — сигнал не исполнен, снимок не тронут', async () => {
    const w = world();
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start'));
    const before = JSON.stringify(await w.store.load(WHO_A.peer));
    const journal = node.messenger.journal.length;

    await node.conversations.receive(
      w.signals.press(refOf(node.messenger, 'Закрыть'), 'p-b', {
        peer: WHO_A.peer,
        sender: WHO_B.sender,
      }),
    );

    expect(node.messenger.journal.slice(journal)).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-b' },
    ]);
    expect(JSON.stringify(await w.store.load(WHO_A.peer))).toBe(before);
    expect(node.logger.records).toMatchObject([
      {
        level: 'warn',
        source: 'chat-ui',
        meta: { messenger: 'memory-editing', kind: 'press' },
      },
    ]);
  });

  test('после перезапуска сигнал чужой личности — не исполнен, снимок прежний', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    const close = refOf(first.messenger, 'Закрыть');
    await first.conversations.close();
    const before = JSON.stringify(await w.store.load(WHO_A.peer));

    const second = w.node();
    await second.conversations.receive(
      w.signals.press(close, 'p-b', {
        peer: WHO_A.peer,
        sender: WHO_B.sender,
      }),
    );

    expect(second.messenger.journal).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-b' },
    ]);
    expect(JSON.stringify(await w.store.load(WHO_A.peer))).toBe(before);
    expect(second.logger.records).toMatchObject([
      {
        level: 'warn',
        source: 'chat-ui',
        meta: { messenger: 'memory-editing', kind: 'press' },
      },
    ]);
  });

  test('бросок порта people — error без данных, на нажатие ответ, беседы нет', async () => {
    const w = world();
    const node = w.node({
      people: async () => {
        throw new Error('people-mark-q7');
      },
    });

    await node.conversations.receive(w.signals.press('e00011', 'p-x'));

    expect(node.messenger.journal).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-x' },
    ]);
    expect(node.logger.records).toEqual([
      {
        level: 'error',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'press', name: 'Error' },
      },
    ]);
    expect(await w.store.load(WHO_A.peer)).toBeUndefined();
  });
});

describe('Conversations — пределы', () => {
  test('id сигнала длиннее 256 — отвергнут без броска, на нажатие ответ; ровно 256 — принят', async () => {
    const w = world();
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start'));
    const journal = node.messenger.journal.length;
    const close = refOf(node.messenger, 'Закрыть');

    await node.conversations.receive({
      ...w.signals.press(close, 'p-long'),
      id: 'i'.repeat(257),
    });
    const rejected = node.messenger.journal.slice(journal);
    await node.conversations.receive({
      ...w.signals.enter('start'),
      id: 'i'.repeat(256),
    });

    expect(rejected).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-long' },
    ]);
    expect(node.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: {
          messenger: 'memory-editing',
          kind: 'press',
          reason: 'signalId',
        },
      },
    ]);
    // Вход сбивает положение: прежнее место уходит, экран — новым сообщением.
    expect(node.messenger.journal.slice(journal).map((e) => e.op)).toEqual([
      'answered',
      'retired',
      'sent',
    ]);
    expect(lastText(node.messenger)).toContain('Мои задачи');
  });

  test('пустой собеседник и длиннее MAX_PEER_LENGTH — сигнал отвергнут: не исполнен, хранилище не читается, запись без данных; ровно MAX_PEER_LENGTH — принят', async () => {
    const w = world();
    const spy = spied(w.store);
    const node = w.node({ store: spy.store });
    const edge = 'p'.repeat(MAX_PEER_LENGTH);

    for (const peer of ['', 'p'.repeat(MAX_PEER_LENGTH + 1)]) {
      await node.conversations.receive(
        w.signals.enter('start', { peer, sender: WHO_A.sender }),
      );
    }
    const rejected = [...node.messenger.journal];
    const loads = [...spy.loads];
    await node.conversations.receive(
      w.signals.enter('start', { peer: edge, sender: WHO_A.sender }),
    );

    expect(rejected).toEqual([]);
    expect(loads).toEqual([]);
    expect(node.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'enter', reason: 'peer' },
      },
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'enter', reason: 'peer' },
      },
    ]);
    expect(lastText(node.messenger, edge)).toContain('Мои задачи');
  });

  test('текст длиннее 65 536 символов — отвергнут без броска; ровно 65 536 — принят', async () => {
    const w = world();
    const node = w.node();

    await node.conversations.receive(w.signals.text('a'.repeat(65_537)));
    const rejected = [...node.messenger.journal];
    await node.conversations.receive(w.signals.text('a'.repeat(65_536)));

    expect(rejected).toEqual([]);
    expect(node.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'text', reason: 'text' },
      },
    ]);
    // Принятый текст без живого экрана открывает вход home.
    expect(lastText(node.messenger)).toContain('Мои задачи');
  });

  test('предел бесед в памяти: давняя выгружена, её следующий сигнал поднимает её из хранилища', async () => {
    const w = world();
    const node = w.node({ limit: 2 });
    const peers = ['peer-1', 'peer-2', 'peer-3'];
    for (const peer of peers) {
      await node.conversations.receive(
        w.signals.enter('start', { peer, sender: WHO_A.sender }),
      );
    }
    const epochOf = (peer: string) =>
      refsOf(node.messenger, peer)[0]?.slice(0, 5);
    const firstEpoch = epochOf('peer-1');

    await w.create('Молоко');
    await w.bus.delivered();
    await node.conversations.settled();
    const counts = peers.map((peer) => visible(node.messenger, peer).length);
    const before = refsOf(node.messenger, 'peer-1').length;
    await node.conversations.receive(
      w.signals.cancel({ peer: 'peer-1', sender: WHO_A.sender }),
    );

    // Выгруженная беседа подписок не держит: проактивного показа у неё нет.
    expect(counts).toEqual([1, 2, 2]);
    expect(lastText(node.messenger, 'peer-1')).toContain('Молоко');
    const restored = refsOf(node.messenger, 'peer-1').slice(before);
    expect(restored.length).toBeGreaterThan(0);
    for (const ref of restored)
      expect(ref.startsWith(firstEpoch ?? '')).toBe(false);
  });
});

describe('Conversations — независимость, лог и settled', () => {
  test('беседы разных собеседников не ждут друг друга', async () => {
    const w = await breadWorld();
    const node = w.node({ app: w.app });
    await node.conversations.receive(w.signals.enter('card'));
    const held = w.gate.hold('completeTask');

    const pressed = node.conversations.receive(
      w.signals.press(refOf(node.messenger, 'Выполнить'), 'p-a'),
    );
    await held.reached;
    await node.conversations.receive(w.signals.enter('start', WHO_B));
    const whileHeld = answered(node.messenger);
    held.release();
    await pressed;
    await w.bus.delivered();
    await node.conversations.settled();

    expect(lastText(node.messenger, WHO_B.peer)).toContain('Мои задачи');
    expect(whileHeld).toEqual([]);
    expect(answered(node.messenger)).toEqual(['p-a']);
  });

  test('конец обработки у прихода сигнала зовётся ровно раз: отметил узел или беседа', async () => {
    const w = world();
    const node = w.node();
    const ends: number[] = [];
    const real = Conversation.prototype.arrive;
    const spy = spyOn(Conversation.prototype, 'arrive').mockImplementation(
      function (this: Conversation, signal) {
        const arrival = real.call(this, signal);
        const at = ends.push(0) - 1;
        return {
          late: arrival.late,
          answered: () => {
            ends[at] = (ends[at] ?? 0) + 1;
            arrival.answered();
          },
        };
      },
    );
    try {
      // Первый сигнал отмечает сама беседа, следующие — узел.
      await node.conversations.receive(w.signals.enter('start'));
      await node.conversations.receive(w.signals.enter('start'));
      await node.conversations.receive(w.signals.enter('start'));
    } finally {
      spy.mockRestore();
    }

    expect(ends).toEqual([1, 1, 1]);
  });

  test('в лог не идут данные собеседника', async () => {
    const w = world();
    const who = { peer: 'peer-mark-q7', sender: 'sender-mark-q7' };
    w.people.set(who.sender, A);
    w.store.put(who.peer, { version: 2, person: 'garbage-mark-q7' });
    const node = w.node();

    await node.conversations.receive({
      ...w.signals.enter('start', who),
      id: 'id-mark-q7-1',
    });
    node.messenger.failNext('unavailable');
    await node.conversations.receive({
      ...w.signals.text('text-mark-q7', who),
      id: 'id-mark-q7-2',
    });
    await node.conversations.receive({
      ...w.signals.press('zzzzz1', 'press-mark-q7-1', who),
      id: `id-mark-q7-${'x'.repeat(300)}`,
    });
    await node.conversations.receive({
      id: 'id-mark-q7-3',
      peer: who.peer,
      sender: who.sender,
      kind: 'attachment',
      attachment: { kind: 'file', handle: 'handle-mark-q7' },
    });
    await node.conversations.receive({
      ...w.signals.press('refmarkq7', 'press-mark-q7-2', who),
      id: 'id-mark-q7-4',
    });
    // Путь: задача списка отмечена (её uuid — в состоянии списка), переход в
    // карточку кладёт список в путь; нажатие на закрытом списке — реакция,
    // ответ с её текстом не доставлен; сигнал «Назад» поднимает список.
    await w.bus.delivered();
    await node.conversations.settled();
    const refFor = (label: string): string => {
      for (const entry of [...visible(node.messenger, who.peer)].reverse()) {
        const option = entry.message.options.find((o) => o.label === label);
        if (option !== undefined) return option.ref;
      }
      throw new Error(`нет варианта «${label}»`);
    };
    let presses = 0;
    const pressFor = async (label: string) => {
      presses += 1;
      await node.conversations.receive({
        ...w.signals.press(refFor(label), `press-mark-q7-p${presses}`, who),
        id: `id-mark-q7-p${presses}`,
      });
    };
    await pressFor('Отметить задачу');
    await pressFor('text-mark-q7');
    const closedRef = refFor('Отметить задачу');
    await pressFor('text-mark-q7');
    const stored = await snapshotOf(w.store, who.peer);
    const card = v.parse(
      v.object({ params: v.object({ taskId: v.string() }) }),
      v.parse(v.object({ address: v.unknown() }), stored.screen?.instance)
        .address,
    );
    node.messenger.failNext('unavailable');
    await node.conversations.receive({
      ...w.signals.press(closedRef, 'press-mark-q7-closed', who),
      id: 'id-mark-q7-closed',
    });
    await node.conversations.receive({
      id: 'id-mark-q7-back',
      peer: who.peer,
      sender: who.sender,
      kind: 'back',
    });

    expect(v.parse(v.array(Instance), stored.path)).toMatchObject([
      { state: { selected: [card.params.taskId] } },
    ]);
    const metas = node.logger.records.map((record) => record.meta);
    expect(metas).toEqual(
      expect.arrayContaining([
        { messenger: 'memory-editing' },
        // Текст сбивает положение: первой уходит `retire` прежнего места.
        {
          messenger: 'memory-editing',
          operation: 'retire',
          reason: 'unavailable',
        },
        { messenger: 'memory-editing', kind: 'press', reason: 'signalId' },
        // Ответ на нажатие с текстом реакции не доставлен.
        {
          messenger: 'memory-editing',
          operation: 'answer',
          reason: 'unavailable',
        },
      ]),
    );
    const log = JSON.stringify(node.logger.records);
    const shown = sent(node.messenger, who.peer).flatMap((entry) =>
      entry.message.options.flatMap((o) => [o.ref, o.label]),
    );
    expect(shown.length).toBeGreaterThan(0);
    for (const mark of [
      'mark-q7',
      'refmarkq7',
      A,
      card.params.taskId,
      'Эта кнопка устарела',
      ...shown,
    ]) {
      expect(log).not.toContain(mark);
    }
  });

  test('settled дожидается проактивного показа без таймеров', async () => {
    const w = world();
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start'));

    await w.create('Молоко');
    await w.bus.delivered();
    await node.conversations.settled();

    expect(visible(node.messenger)).toHaveLength(2);
    expect(lastText(node.messenger)).toContain('Молоко');
  });

  test('перечитывание по событию, перезапуск без close — нажатие на перечитанном виде исполняется', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await w.create('Молоко');
    await w.bus.delivered();
    await first.conversations.settled();
    const refreshed = lastText(first.messenger);
    const create = refOf(first.messenger, 'Создать задачу');

    const second = w.node();
    await second.conversations.receive(w.signals.press(create, 'p-create'));

    expect(visible(first.messenger)).toHaveLength(2);
    expect(refreshed).toContain('Молоко');
    const texts = sent(second.messenger).map(text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain('Название задачи');
    expect(answered(second.messenger)).toEqual(['p-create']);
  });
});

describe('Conversations — хранилище и сборка', () => {
  test('сбой записи хранилища — error без данных, беседа работает дальше в памяти', async () => {
    const w = world();
    const failing: ConversationStore = {
      load: async () => undefined,
      save: async () => {
        throw new Error('save-mark-q7');
      },
    };
    const node = w.node({ store: failing });

    await node.conversations.receive(w.signals.enter('start'));
    await node.conversations.receive(w.signals.cancel());

    expect(sent(node.messenger).map(text)).toHaveLength(2);
    expect(lastText(node.messenger)).toContain('Мои задачи');
    const errors = node.logger.records.filter((r) => r.level === 'error');
    expect(errors.length).toBeGreaterThan(0);
    for (const record of errors) {
      expect(record).toMatchObject({
        source: 'chat-ui',
        meta: { messenger: 'memory-editing', operation: 'save' },
      });
    }
    const log = JSON.stringify(node.logger.records);
    expect(log).not.toContain('mark-q7');
    expect(log).not.toContain(WHO_A.peer);
  });

  test('снимок сверх предела схемы не пишется — error без данных, прежний снимок в хранилище цел, беседа работает в памяти', async () => {
    const w = world();
    // Личность длиннее предела схемы (64): беседа её не режет, снимок выходит
    // за схему; вызывающего для неё подставляет тест. В хранилище — прежняя запись.
    const long = `mark-q7-${'x'.repeat(MAX_PERSON_LENGTH)}`;
    const before = { version: 2, person: long, serial: 0, refs: [], seen: [] };
    w.store.put(WHO_A.peer, before);
    const node = w.node({
      people: async () => long,
      callers: {
        resolve: (_uuid, trace) => w.example.callers.resolve(A, trace),
      },
    });

    await node.conversations.receive(w.signals.enter('start'));
    await node.conversations.receive(w.signals.cancel());
    await node.conversations.close();

    const errors = node.logger.records.filter((r) => r.level === 'error');
    expect(errors.length).toBeGreaterThan(0);
    for (const record of errors) {
      expect(record).toMatchObject({
        source: 'chat-ui',
        meta: {
          messenger: 'memory-editing',
          operation: 'save',
          reason: 'schema',
        },
      });
    }
    expect(await w.store.load(WHO_A.peer)).toEqual(before);
    expect(sent(node.messenger).length).toBeGreaterThan(1);
    const log = JSON.stringify(node.logger.records);
    expect(log).not.toContain('mark-q7');
    expect(log).not.toContain('xxxxxxxx');
    expect(log).not.toContain(WHO_A.peer);
    expect(log).not.toContain(A);
  });

  test('сбой чтения хранилища — сигнал не исполнен, прежний снимок не перезаписан, следующий сигнал после починки поднимает прежнюю беседу', async () => {
    const w = await breadWorld();
    const first = w.node({ app: w.app });
    await first.conversations.receive(w.signals.enter('card'));
    const done = refOf(first.messenger, 'Выполнить');
    await first.conversations.close();
    const before = JSON.stringify(await w.store.load(WHO_A.peer));
    let broken = true;
    const flaky: ConversationStore = {
      load: async (peer) => {
        if (broken) throw new Error('load-mark-q7');
        return w.store.load(peer);
      },
      save: (peer, snapshot) => w.store.save(peer, snapshot),
    };
    const second = w.node({ app: w.app, store: flaky });

    await second.conversations.receive(w.signals.press(done, 'p-1'));
    const failed = sent(second.messenger);
    const after = JSON.stringify(await w.store.load(WHO_A.peer));
    const errors = [...second.logger.records];
    broken = false;
    await second.conversations.receive(w.signals.press(done, 'p-2'));
    await w.bus.delivered();
    await second.conversations.settled();

    expect(failed.map((entry) => `${entry.via}: ${text(entry)}`)).toEqual([
      'show: Сейчас не получилось. Попробуй позже.',
    ]);
    expect(failed[0]?.message.options).toEqual([]);
    expect(after).toBe(before);
    expect(errors).toEqual([
      {
        level: 'error',
        source: 'chat-ui',
        message: expect.any(String),
        meta: expect.objectContaining({
          messenger: 'memory-editing',
          operation: 'load',
        }),
      },
    ]);
    expect(records('completeTask')).toMatchObject([{ result: { ok: true } }]);
    expect(lastText(second.messenger)).toContain('Статус: выполнена');
    expect(answered(second.messenger)).toEqual(['p-1', 'p-2']);
    const log = JSON.stringify(second.logger.records);
    expect(log).not.toContain('mark-q7');
    expect(log).not.toContain(WHO_A.peer);
  });

  test('бросок сборки беседы — error без данных, на нажатие ответ; следующий сигнал собирает беседу', async () => {
    const w = world();
    let broken = true;
    const node = w.node({
      epochs: () => {
        if (!broken) return 'e9999';
        broken = false;
        throw new Error('build-mark-q7');
      },
    });

    await node.conversations.receive(w.signals.press('e00011', 'p-x'));
    const failed = [...node.messenger.journal];
    await node.conversations.receive(w.signals.enter('start'));

    expect(failed).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-x' },
    ]);
    expect(node.logger.records).toEqual([
      {
        level: 'error',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'press', name: 'Error' },
      },
    ]);
    expect(lastText(node.messenger)).toContain('Мои задачи');
  });

  test('бросок порта мест при пробуждении — экран и черновик снимка не потеряны, следующий сигнал пробует снова', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.receive(
      w.signals.press(refOf(first.messenger, 'Создать задачу'), 'p-create'),
    );
    await first.conversations.close();
    const saved = await snapshotOf(w.store);
    let broken = true;
    const second = w.node({
      places: {
        place: async (uuid, trace) => {
          if (broken) throw new Error('place-mark-q7');
          return places.place(uuid, trace);
        },
      },
    });

    await second.conversations.receive(w.signals.text('Молоко'));
    const kept = await snapshotOf(w.store);
    broken = false;
    await second.conversations.receive(w.signals.text('Молоко'));
    await w.bus.delivered();
    await second.conversations.settled();

    expect(saved.screen).toBeDefined();
    expect(saved.draft).toBeDefined();
    expect(kept.screen).toEqual(saved.screen);
    expect(kept.draft).toEqual(saved.draft);
    expect(second.logger.records).toEqual([
      {
        level: 'error',
        source: 'chat-ui',
        message: expect.any(String),
        meta: { messenger: 'memory-editing', kind: 'text', name: 'Error' },
      },
    ]);
    expect(records('createTask')).toMatchObject([{ result: { ok: true } }]);
  });

  test('дефект беседы — снимок всё равно записан: повтор сигнала после перезапуска без close отсеян', async () => {
    const w = world();
    const first = w.node({
      places: {
        place: async () => {
          throw new Error('place-mark-q7');
        },
      },
    });
    const enter = w.signals.enter('start');
    await first.conversations.receive(enter);

    const second = w.node();
    await second.conversations.receive(enter);

    expect(first.logger.records).toMatchObject([
      {
        level: 'error',
        meta: { messenger: 'memory-editing', kind: 'enter', name: 'Error' },
      },
    ]);
    expect((await snapshotOf(w.store)).seen).toEqual([enter.id]);
    expect(second.messenger.journal).toEqual([]);
  });

  test('сборка: нет входа home или возможности не годятся — бросок', () => {
    const w = world();
    const editing = MemoryMessenger.editing().capabilities;
    const withOptions = (options: Partial<OptionLimits>) =>
      new MemoryMessenger({
        capabilities: {
          ...editing,
          options: { ...editing.options, ...options },
        },
      });

    expect(() => w.node({ home: 'nowhere' })).toThrow();
    expect(() => w.node({ messenger: withOptions({ max: 2 }) })).toThrow();
    expect(() => w.node({ messenger: withOptions({ ref: 15 }) })).toThrow();
    expect(() => w.node()).not.toThrow();
  });

  test('сборка: в шаблоне справки продукта слот не своей строки — бросок с ключом строки и слотом', () => {
    const w = world();
    const P = PRODUCT_HELP_TEXTS;
    const help = (texts: HelpTexts) => ({ texts: { help: texts } });

    expect(() =>
      w.node(help({ ...P, input: '«{cancle}» — {cancel}' })),
    ).toThrow(/Conversations.*справк.*input.*\{cancle\}/);
    expect(() => w.node(help({ ...P, buttons: 'Жми {help}.' }))).toThrow(
      /Conversations.*справк.*buttons.*\{help\}/,
    );
    expect(() => w.node(help(P))).not.toThrow();
  });

  test('сборка: карточка справки длиннее сообщения мессенджера — бросок с ключом карточки', () => {
    const w = world();
    const help = { ...PRODUCT_HELP_TEXTS, buttons: 'я'.repeat(100_000) };

    expect(() => w.node({ texts: { help } })).toThrow(
      /Conversations: карточки справки длиннее .*platform/,
    );
  });

  test('сборка: загрузчики кода другого приложения — бросок конструктора с именами приложений', () => {
    const w = world();

    expect(() => w.node({ codes: exampleCodes({}, cardApp(A)) })).toThrow(
      /Conversations.*exampleDialogCard.*exampleDialog/,
    );
  });

  test('сборка: загрузчики кода всего набора — бросок конструктора с именами набора и приложения', () => {
    const w = world();

    expect(() => w.node({ codes: exampleCodes() })).toThrow(
      /Conversations.*exampleUi.*exampleDialog/,
    );
  });

  test('сборка: представления другого приложения — бросок конструктора с именами приложений', () => {
    const w = world();

    expect(() => w.node({ views: exampleDialogViews(cardApp(A)) })).toThrow(
      /Conversations.*представлен.*exampleDialogCard.*exampleDialog/,
    );
  });

  test('сборка: представления всего набора — бросок конструктора с именами набора и приложения', () => {
    const w = world();

    expect(() => w.node({ views: exampleDialogViews() })).toThrow(
      /Conversations.*представлен.*exampleUi.*exampleDialog/,
    );
  });
});

describe('Conversations — уведомления', () => {
  test('получатель с беседой из хранилища: уведомление доставлено собеседнику из peers, снимок записан', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.close();
    const before = await snapshotOf(w.store);
    const second = w.node();

    await expect(
      second.conversations.deliver(assigned(A, 'e-1')),
    ).resolves.toBe('delivered');

    const [notice, ...rest] = notices(second.messenger);
    expect(rest).toEqual([]);
    if (notice === undefined) throw new Error('уведомление не дошло');
    expect(text(notice)).toBe('Тебе назначена задача: Сыр');
    expect(notice.message.options.map((o) => o.label)).toEqual(['Поручения']);
    expect(
      second.messenger.journal.filter(
        (e) =>
          e.op === 'community' || e.op === 'topic' || e.peer !== WHO_A.peer,
      ),
    ).toEqual([]);
    const saved = await snapshotOf(w.store);
    expect(saved.notified).toHaveLength(1);
    expect(saved.refs).toHaveLength(before.refs.length + 1);
    expect(saved.refs).toContainEqual(
      expect.objectContaining({
        ref: notice.message.options[0]?.ref,
        kind: 'open',
      }),
    );
    expect(second.logger.records).toEqual([]);
  });

  test('повтор по событию — один раз у каждого получателя, отсев в беседе каждого свой; исход — delivered, затем repeat', async () => {
    const w = world();
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start', WHO_A));
    await node.conversations.receive(w.signals.enter('start', WHO_B));

    const outcomes: unknown[] = [];
    for (const recipient of [A, B, A, B]) {
      outcomes.push(
        await node.conversations.deliver(assigned(recipient, 'e-1')),
      );
    }

    expect(outcomes).toEqual(['delivered', 'delivered', 'repeat', 'repeat']);
    expect(notices(node.messenger, WHO_A.peer)).toHaveLength(1);
    expect(notices(node.messenger, WHO_B.peer)).toHaveLength(1);
  });

  test('нет собеседника у получателя — warn без данных, не бросает, ничего не доставлено', async () => {
    const w = world();
    const asked: string[] = [];
    const node = w.node({
      peers: async (person) => {
        asked.push(person);
        return undefined;
      },
    });

    await expect(node.conversations.deliver(assigned(A, 'e-1'))).resolves.toBe(
      'undelivered',
    );

    expect(asked).toEqual([A]);
    expect(node.messenger.journal).toEqual([]);
    expect(await w.store.load(WHO_A.peer)).toBeUndefined();
    expect(node.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: CONVERSATION_TEXTS.noPeer,
        meta: { messenger: 'memory-editing' },
      },
    ]);
  });

  test('в беседе другая личность — warn, не бросает, ничего не доставлено, снимок прежний', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start', WHO_B));
    await first.conversations.close();
    const before = JSON.stringify(await w.store.load(WHO_B.peer));
    // Получателю A указана чужая беседа собеседника B.
    const asked: string[] = [];
    const node = w.node({
      peers: async (person) => {
        asked.push(person);
        return WHO_B.peer;
      },
    });

    await expect(node.conversations.deliver(assigned(A, 'e-1'))).resolves.toBe(
      'undelivered',
    );

    expect(asked).toEqual([A]);
    expect(node.messenger.journal).toEqual([]);
    expect(JSON.stringify(await w.store.load(WHO_B.peer))).toBe(before);
    expect(node.logger.records).toMatchObject([
      {
        level: 'warn',
        message: CONVERSATION_TEXTS.noticeForeign,
        meta: { messenger: 'memory-editing' },
      },
    ]);
  });

  test('сбой чтения хранилища — error без данных, не бросает, ничего не доставлено; прежний снимок цел', async () => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.close();
    const before = JSON.stringify(await w.store.load(WHO_A.peer));
    const broken: ConversationStore = {
      load: async () => {
        throw new Error('load-mark-q7');
      },
      save: (peer, snapshot) => w.store.save(peer, snapshot),
    };
    const node = w.node({ store: broken });

    await expect(node.conversations.deliver(assigned(A, 'e-1'))).resolves.toBe(
      'undelivered',
    );

    expect(node.messenger.journal).toEqual([]);
    expect(JSON.stringify(await w.store.load(WHO_A.peer))).toBe(before);
    expect(node.logger.records).toMatchObject([
      {
        level: 'error',
        message: CONVERSATION_TEXTS.loadFailed,
        meta: { operation: 'load' },
      },
    ]);
    expect(JSON.stringify(node.logger.records)).not.toContain('mark-q7');
  });

  test('нет уведомления в наборе (чужой id, id экрана) — warn, не бросает, ничего не доставлено', async () => {
    const w = world();
    const asked: string[] = [];
    const node = w.node({
      peers: async (person) => {
        asked.push(person);
        return WHO_A.peer;
      },
    });

    for (const id of ['exampleUi/todo/missing', 'exampleUi/todo/taskList']) {
      await expect(
        node.conversations.deliver(assigned(A, 'e-1', { notification: id })),
      ).resolves.toBe('undelivered');
    }

    expect(asked).toEqual([]);
    expect(node.messenger.journal).toEqual([]);
    expect(node.logger.records).toMatchObject([
      {
        level: 'warn',
        message: CONVERSATION_TEXTS.noNotification,
        meta: { messenger: 'memory-editing' },
      },
      {
        level: 'warn',
        message: CONVERSATION_TEXTS.noNotification,
        meta: { messenger: 'memory-editing' },
      },
    ]);
  });

  test('уведомление и сигнал одного собеседника — по очереди: уведомление после сигнала, снимок содержит оба', async () => {
    const w = await breadWorld();
    const node = w.node({ app: w.app });
    await node.conversations.receive(w.signals.enter('card'));
    const held = w.gate.hold('completeTask');
    const pressed = node.conversations.receive(
      w.signals.press(refOf(node.messenger, 'Выполнить'), 'p-a'),
    );
    await held.reached;

    const delivering = node.conversations.deliver(assigned(A, 'e-1'));
    // Беседа другого собеседника за это время отработала целиком.
    await node.conversations.receive(w.signals.enter('start', WHO_B));
    const whileHeld = notices(node.messenger);
    held.release();
    await Promise.all([pressed, delivering]);
    await w.bus.delivered();
    await node.conversations.settled();

    expect(whileHeld).toEqual([]);
    const journal = node.messenger.journal.filter(
      (entry) =>
        entry.op !== 'community' &&
        entry.op !== 'topic' &&
        entry.peer === WHO_A.peer,
    );
    const answeredAt = journal.findIndex((entry) => entry.op === 'answered');
    const noticeAt = journal.findIndex(
      (entry) => entry.op === 'sent' && entry.via === 'notify',
    );
    expect(answeredAt).toBeGreaterThanOrEqual(0);
    expect(noticeAt).toBeGreaterThan(answeredAt);
    const saved = await snapshotOf(w.store);
    expect(saved.notified).toHaveLength(1);
    expect(records('completeTask')).toMatchObject([{ result: { ok: true } }]);
  });

  test('дефект представления (данные не по схеме) — error с именем, deliver не бросает, ссылок в таблице не осталось', async () => {
    const w = world();
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start'));
    const before = await snapshotOf(w.store);

    await expect(
      node.conversations.deliver(
        assigned(A, 'e-1', { data: { title: 4242917 } }),
      ),
    ).resolves.toBe('undelivered');
    await node.conversations.close();

    expect(node.logger.records).toEqual([
      {
        level: 'error',
        source: 'chat-ui',
        message: expect.any(String),
        meta: {
          messenger: 'memory-editing',
          operation: 'notify',
          name: 'ValiError',
        },
      },
    ]);
    expect(notices(node.messenger)).toEqual([]);
    const saved = await snapshotOf(w.store);
    expect(saved.refs).toEqual(before.refs);
    expect(saved.notified ?? []).toEqual([]);
  });

  test('в лог дефекта представления и отсутствия собеседника данные не идут', async () => {
    const w = world();
    w.peers.delete(B);
    const node = w.node();
    await node.conversations.receive(w.signals.enter('start'));

    await node.conversations.deliver(
      assigned(A, 'ev-mark-q7', { data: { title: 4242917 } }),
    );
    await node.conversations.deliver(
      assigned(B, 'ev-mark-q7', { data: { title: 'title-mark-q7' } }),
    );
    await node.conversations.close();

    expect(node.logger.records).toMatchObject([
      { level: 'error', meta: { operation: 'notify', name: 'ValiError' } },
      { level: 'warn', message: CONVERSATION_TEXTS.noPeer },
    ]);
    const log = JSON.stringify(node.logger.records);
    for (const mark of [
      'mark-q7',
      '4242917',
      A,
      B,
      WHO_A.peer,
      WHO_B.peer,
      'assignedTasks',
      'Поручения',
    ]) {
      expect(log).not.toContain(mark);
    }
  });
});

/** Хранилище с учётом обращений: что читали и что писали. */
const spied = (inner: ConversationStore) => {
  const loads: string[] = [];
  const saves: string[] = [];
  const store: ConversationStore = {
    load: (peer) => {
      loads.push(peer);
      return inner.load(peer);
    },
    save: (peer, snapshot) => {
      saves.push(peer);
      return inner.save(peer, snapshot);
    },
  };
  return { store, loads, saves };
};

/** Эпоха ссылок последнего уведомления собеседнику: меняется, когда беседу подняли заново. */
const epochOfNotice = (messenger: MemoryMessenger, peer: string) =>
  notices(messenger, peer).at(-1)?.message.options[0]?.ref.slice(0, 5);

/** Мессенджер, чей порт `notify` бросает. */
class BrokenNotify extends MemoryMessenger {
  constructor() {
    super({
      capabilities: MemoryMessenger.editing().capabilities,
      clock: () => T0,
    });
  }

  override async notify(): Promise<never> {
    throw new Error('port-mark-z3');
  }
}

describe('Conversations — уведомления: отказы и выгрузка', () => {
  test('peers бросает — deliver не бросает, error с именем ошибки и операцией notify, ничего не доставлено', async () => {
    const w = world();
    const node = w.node({
      peers: async () => {
        throw new TypeError('peers-mark-z3');
      },
    });

    await expect(
      node.conversations.deliver(assigned(A, 'ev-mark-z3')),
    ).resolves.toBe('undelivered');

    expect(node.messenger.journal).toEqual([]);
    expect(node.logger.records).toMatchObject([
      {
        level: 'error',
        meta: {
          messenger: 'memory-editing',
          operation: 'notify',
          name: 'TypeError',
        },
      },
    ]);
    const log = JSON.stringify(node.logger.records);
    for (const mark of ['mark-z3', A, 'Сыр']) expect(log).not.toContain(mark);
  });

  test('сверх предела занятую беседу не выгружают: доставка чужому не ждёт, после ответа — выгружают', async () => {
    const w = world();
    const node = w.node({ limit: 1, peers: async (uuid) => `peer-${uuid}` });
    await node.conversations.deliver(assigned(A, 'e-0'));
    const busy = { peer: `peer-${A}`, sender: WHO_A.sender };
    const held = w.gate.hold('listTasks');
    const answering = node.conversations.receive(
      w.signals.enter('start', busy),
    );
    await held.reached;
    const close = spyOn(Conversation.prototype, 'close');
    try {
      const delivered = Promise.all([
        node.conversations.deliver(assigned(B, 'e-1')),
        node.conversations.deliver(assigned(testUuid(20), 'e-2')),
      ]);
      // Без ответа A доставки не должны стоять; срок — сторож, а не проверка.
      const first = await Promise.race([delivered, Bun.sleep(4000)]);
      // Тот, кому доставляют, сам из памяти не уходит: эпоха ссылок та же.
      const last = `peer-${testUuid(20)}`;
      const epoch = epochOfNotice(node.messenger, last);
      await node.conversations.deliver(assigned(testUuid(20), 'e-3'));
      expect(epochOfNotice(node.messenger, last)).toBe(epoch);
      held.release();
      await answering;

      expect(first).toEqual(['delivered', 'delivered']);
      // Бесед было три: в памяти осталась одна.
      expect(close).toHaveBeenCalledTimes(2);
      expect(epoch).toBeDefined();
    } finally {
      close.mockRestore();
    }
    expect((await snapshotOf(w.store, `peer-${A}`)).screen).toBeDefined();
  });

  test('порт notify бросает — deliver не бросает, error, снимок не записан, беседа выгружена', async () => {
    const w = world();
    const spy = spied(w.store);
    const node = w.node({
      messenger: new BrokenNotify(),
      store: spy.store,
      limit: 1,
    });

    await expect(
      node.conversations.deliver(assigned(A, 'ev-mark-z3')),
    ).resolves.toBe('undelivered');

    expect(spy.saves).toEqual([]);
    expect(node.logger.records).toMatchObject([
      {
        level: 'error',
        meta: {
          messenger: 'memory-editing',
          operation: 'notify',
          name: 'Error',
        },
      },
    ]);
    const log = JSON.stringify(node.logger.records);
    for (const mark of ['mark-z3', A, 'Сыр']) expect(log).not.toContain(mark);
  });

  test('чужая личность у беседы в памяти — warn noticeForeign, ничего не доставлено', async () => {
    const w = world();
    const node = w.node({ peers: async () => WHO_B.peer });
    await node.conversations.receive(w.signals.enter('start', WHO_B));
    const before = node.messenger.journal.length;

    await expect(node.conversations.deliver(assigned(A, 'e-1'))).resolves.toBe(
      'undelivered',
    );

    expect(node.messenger.journal).toHaveLength(before);
    expect(node.logger.records).toMatchObject([
      {
        level: 'warn',
        message: CONVERSATION_TEXTS.noticeForeign,
        meta: { messenger: 'memory-editing' },
      },
    ]);
  });

  test('у собеседника нет беседы и снимка — создаётся беседа получателя, уведомление доставлено, снимок с личностью получателя', async () => {
    const w = world();
    const node = w.node();

    await node.conversations.deliver(assigned(B, 'e-1'));

    expect(notices(node.messenger, WHO_B.peer)).toHaveLength(1);
    const saved = await snapshotOf(w.store, WHO_B.peer);
    expect(saved.person).toBe(B);
    expect(saved.notified).toHaveLength(1);
    expect(node.logger.records).toEqual([]);
  });

  test('порт отказал — исход undelivered, снимок не пишется', async () => {
    const w = world();
    const spy = spied(w.store);
    const messenger = MemoryMessenger.editing();
    const node = w.node({ messenger, store: spy.store });
    messenger.failNext('unavailable');

    await expect(node.conversations.deliver(assigned(A, 'e-1'))).resolves.toBe(
      'undelivered',
    );

    expect(notices(messenger)).toEqual([]);
    expect(spy.saves).toEqual([]);
    expect(node.logger.records).toMatchObject([
      { level: 'warn', meta: { operation: 'notify', reason: 'unavailable' } },
    ]);
  });

  test('бросок выгрузки чужой беседы после отправки — исход delivered, снимок записан, сбой уборки — error в логе', async () => {
    const w = world();
    const spy = spied(w.store);
    const node = w.node({ store: spy.store, limit: 1 });
    await node.conversations.deliver(assigned(A, 'e-1'));
    const close = spyOn(Conversation.prototype, 'close').mockImplementation(
      () => {
        throw new TypeError('сбой уборки');
      },
    );
    try {
      await expect(
        node.conversations.deliver(assigned(B, 'e-1')),
      ).resolves.toBe('delivered');
    } finally {
      close.mockRestore();
    }

    expect(notices(node.messenger, WHO_B.peer)).toHaveLength(1);
    expect(spy.saves).toContain(WHO_B.peer);
    expect(node.logger.records).toMatchObject([
      { level: 'error', meta: { operation: 'unload', name: 'TypeError' } },
    ]);
  });

  test('после доставки беседа выгружается: бесед в памяти не больше предела', async () => {
    const w = world();
    const node = w.node({ limit: 1 });

    await node.conversations.deliver(assigned(A, 'e-1'));
    const first = epochOfNotice(node.messenger, WHO_A.peer);
    await node.conversations.deliver(assigned(B, 'e-1'));
    await node.conversations.deliver(assigned(A, 'e-2'));

    // Беседа A была выгружена и поднята из хранилища: эпоха ссылок новая.
    expect(first).toBeDefined();
    expect(epochOfNotice(node.messenger, WHO_A.peer)).not.toBe(first);
  });

  test('бросок представления беседу в памяти не оставляет', async () => {
    const w = world();
    const node = w.node({ limit: 1 });

    await node.conversations.deliver(assigned(A, 'e-1'));
    const first = epochOfNotice(node.messenger, WHO_A.peer);
    await node.conversations.deliver(
      assigned(B, 'e-1', { data: { title: 4242917 } }),
    );
    await node.conversations.deliver(assigned(A, 'e-2'));

    expect(epochOfNotice(node.messenger, WHO_A.peer)).not.toBe(first);
    expect(node.logger.records).toMatchObject([
      { level: 'error', meta: { operation: 'notify', name: 'ValiError' } },
    ]);
  });

  test.each([
    ['пустой', ''],
    ['длиннее предела', 'x'.repeat(MAX_PEER_LENGTH + 1)],
  ])(
    'собеседник из peers %s — warn noPeer, хранилище не читается',
    async (_, peer) => {
      const w = world();
      const spy = spied(w.store);
      const node = w.node({ peers: async () => peer, store: spy.store });

      await expect(
        node.conversations.deliver(assigned(A, 'ev-mark-z3')),
      ).resolves.toBe('undelivered');

      expect(spy.loads).toEqual([]);
      expect(node.messenger.journal).toEqual([]);
      expect(node.logger.records).toEqual([
        {
          level: 'warn',
          source: 'chat-ui',
          message: CONVERSATION_TEXTS.noPeer,
          meta: { messenger: 'memory-editing' },
        },
      ]);
      const log = JSON.stringify(node.logger.records);
      for (const mark of ['mark-z3', A, 'xxxx']) {
        expect(log).not.toContain(mark);
      }
    },
  );
});

describe('Conversations — действия уведомления', () => {
  /** Вызывающие мира, помнящие, чьё `uuid` у них спрашивали. */
  const spied = (w: ReturnType<typeof world>) => {
    const resolved: string[] = [];
    const callers: ConversationsSpec<ExampleUser>['callers'] = {
      resolve: (uuid, trace) => {
        resolved.push(uuid);
        return w.example.callers.resolve(uuid, trace);
      },
    };
    return { resolved, callers };
  };

  /** Уведомление A с кнопкой «Выполнить» по задаче `taskId` — ссылка кнопки. */
  const deliverAction = async (
    w: Awaited<ReturnType<typeof breadWorld>>,
    node: ReturnType<ReturnType<typeof world>['node']>,
  ): Promise<string> => {
    await node.conversations.deliver(
      assigned(A, 'e-1', {
        actions: [
          {
            name: 'complete',
            input: { taskId: w.bread },
            reply: 'Задача «Хлеб» выполнена.',
          },
        ],
      }),
    );
    const [notice] = notices(node.messenger);
    const ref = notice?.message.options.find(
      (option) => option.label === 'Выполнить',
    )?.ref;
    if (ref === undefined) throw new Error('у уведомления нет кнопки действия');
    return ref;
  };

  const replies = (messenger: MemoryMessenger, peer: string = WHO_A.peer) =>
    messenger.journal.flatMap((entry) =>
      entry.op === 'answered' && entry.peer === peer && entry.text !== undefined
        ? [entry.text]
        : [],
    );

  test('нажатие идёт через сессию личности получателя: вызывающий — владелец беседы, задача выполнена, ответ — reply', async () => {
    const w = await breadWorld();
    const spy = spied(w);
    const node = w.node({ callers: spy.callers });
    const ref = await deliverAction(w, node);
    spy.resolved.length = 0;

    await node.conversations.receive(w.signals.press(ref, 'p-act'));

    expect(spy.resolved).toEqual([A]);
    expect(records('completeTask')).toEqual([
      { op: 'completeTask', result: { ok: true } },
    ]);
    expect(replies(node.messenger)).toEqual(['Задача «Хлеб» выполнена.']);
  });

  test('ссылка действия из беседы другой личности — «Эта кнопка устарела.», UC не вызван', async () => {
    const w = await breadWorld();
    const spy = spied(w);
    const node = w.node({ callers: spy.callers });
    await node.conversations.receive(w.signals.enter('start', WHO_B));
    const ref = await deliverAction(w, node);
    spy.resolved.length = 0;

    await node.conversations.receive(w.signals.press(ref, 'p-foreign', WHO_B));

    expect(replies(node.messenger, WHO_B.peer)).toEqual([
      CONVERSATION_TEXTS.unknownRef,
    ]);
    expect(records('completeTask')).toEqual([]);
    expect(spy.resolved).toEqual([]);
  });
});

describe('Conversations — снимок экрана не восстановлен', () => {
  test.each([
    ['снимок экземпляра — не объект', 'мусор'],
    [
      'параметры экрана не по схеме',
      {
        address: { screen: 'exampleUi/todo/taskList', params: { page: -1 } },
        state: null,
        revision: 1,
      },
    ],
  ])('%s — заметка и вход start', async (_, instance) => {
    const w = world();
    const first = w.node();
    await first.conversations.receive(w.signals.enter('start'));
    await first.conversations.close();
    const saved = await snapshotOf(w.store);
    if (saved.screen === undefined) throw new Error('в снимке нет экрана');
    w.store.put(WHO_A.peer, {
      ...saved,
      screen: { ...saved.screen, instance },
    });
    const second = w.node();

    await second.conversations.receive(w.signals.cancel());

    const texts = sent(second.messenger).map(text);
    expect(texts[0]).toBe('Прежний экран не восстановлен — начнём сначала.');
    expect(texts[1]).toContain('Мои задачи');
    expect(texts).toHaveLength(2);
    const now = v.parse(Instance, (await snapshotOf(w.store)).screen?.instance);
    expect(now.address).toEqual({
      screen: 'exampleUi/todo/taskList',
      params: { page: 0 },
    });
  });
});

describe('Conversations — тексты устаревшей кнопки', () => {
  const STALE = 'Эта кнопка устарела.';

  /** Три задачи: на странице две, есть «Дальше». */
  const threeTasks = async (w: ReturnType<typeof world>) => {
    await w.create('Хлеб');
    await w.create('Молоко');
    await w.create('Сыр');
    await w.bus.delivered();
  };

  /** Нажатия по ссылке ушедшего экрана и по неизвестной ссылке; текст ответа каждого. */
  const staleReactions = async (texts?: ConversationTextOverrides) => {
    const w = world();
    await threeTasks(w);
    const node = w.node(texts === undefined ? {} : { texts });
    await node.conversations.receive(w.signals.enter('start'));
    const old = refOf(node.messenger, 'Дальше');
    await node.conversations.receive(w.signals.press(old, 'p-next'));
    const reactionTo = async (ref: string, press: string) => {
      const from = node.messenger.journal.length;
      await node.conversations.receive(w.signals.press(ref, press));
      return node.messenger.journal.slice(from);
    };
    return {
      closed: await reactionTo(old, 'p-closed'),
      unknown: await reactionTo('zzzzz9', 'p-unknown'),
    };
  };

  test('ссылка ушедшего экрана (closed) — ответ «Эта кнопка устарела.»', async () => {
    const { closed } = await staleReactions();

    expect(closed).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-closed', text: STALE },
    ]);
  });

  test('неизвестная ссылка (unknownRef) — ответ «Эта кнопка устарела.»', async () => {
    const { unknown } = await staleReactions();

    expect(unknown).toEqual([
      { op: 'answered', peer: WHO_A.peer, press: 'p-unknown', text: STALE },
    ]);
  });

  test('texts заменяет оба текста: closed и unknownRef — каждый свой', async () => {
    const { closed, unknown } = await staleReactions({
      closed: 'Экран закрыт-a1',
      unknownRef: 'Нет такой-a1',
    });

    expect(closed).toEqual([
      {
        op: 'answered',
        peer: WHO_A.peer,
        press: 'p-closed',
        text: 'Экран закрыт-a1',
      },
    ]);
    expect(unknown).toEqual([
      {
        op: 'answered',
        peer: WHO_A.peer,
        press: 'p-unknown',
        text: 'Нет такой-a1',
      },
    ]);
  });

  test('texts частичный: заменён только closed — unknownRef прежний', async () => {
    const { closed, unknown } = await staleReactions({ closed: 'Закрыт-a2' });

    expect(closed).toMatchObject([{ op: 'answered', text: 'Закрыт-a2' }]);
    expect(unknown).toMatchObject([{ op: 'answered', text: STALE }]);
  });

  test('texts не попадает в записи лога: текст замены в лог не идёт', async () => {
    const w = world();
    await threeTasks(w);
    const node = w.node({ texts: { closed: 'Закрыт-лог-a3' } });
    await node.conversations.receive(w.signals.enter('start'));
    const old = refOf(node.messenger, 'Дальше');
    await node.conversations.receive(w.signals.press(old, 'p-next'));

    await node.conversations.receive(w.signals.press(old, 'p-closed'));

    expect(JSON.stringify(node.logger.records)).not.toContain('Закрыт-лог-a3');
  });
});

describe('Conversations — «ответ готовится»', () => {
  test('after узла получает беседа; busy — собеседнику сигнала через страж лимитов', async () => {
    const { node, signals } = world();
    const messenger = new MemoryMessenger({
      capabilities: MemoryMessenger.editing().capabilities,
      busy: true,
    });
    const delays: number[] = [];
    const { conversations } = node({
      messenger,
      after: (ms, run) => {
        delays.push(ms);
        if (ms === 1000) run();
        return () => {};
      },
    });

    await conversations.receive(signals.enter('start'));

    expect(delays).toEqual([1000, 4000]);
    expect(messenger.busied).toEqual([WHO_A.peer]);
  });
});

describe('Conversations — часы повторов экрана', () => {
  test('after узла — часы и чтения по сигналу: тест продукта проходит повторы сам', async () => {
    const w = world();
    const timers: (() => void)[] = [];
    const node = w.node({
      after: (_ms, run) => {
        timers.push(run);
        return () => {};
      },
    });
    await node.conversations.receive(w.signals.enter('start'));
    w.gate.silent(ListTasksUcDef.name);

    await w.create('Молоко');
    await w.bus.delivered();
    await node.conversations.settled();
    for (let run = timers.shift(); run !== undefined; run = timers.shift()) {
      run();
      await node.conversations.settled();
    }

    expect(lastText(node.messenger)).toContain(CONVERSATION_TEXTS.behind);
  });
});

describe('Conversations — уведомление без звука', () => {
  /** Узел с беседой получателя A и доставленное ему уведомление: исход и запись. */
  const delivered = async (quiet?: ConversationsSpec<ExampleUser>['quiet']) => {
    const w = world();
    const node = w.node(quiet === undefined ? {} : { quiet });
    await node.conversations.receive(w.signals.enter('start'));
    const outcome = await node.conversations.deliver(assigned(A, 'e-1'));
    const [notice, ...rest] = notices(node.messenger);
    expect(rest).toEqual([]);
    return { ...node, outcome, notice };
  };

  test.each([
    ['значением', (): boolean => true],
    ['промисом', async (): Promise<boolean> => true],
  ] as const)(
    'quiet ответил true %s — без звука; в порт пришло само уведомление',
    async (_, answer) => {
      const asked: DeliveredNotification[] = [];
      const node = await delivered((notice) => {
        asked.push(notice);
        return answer();
      });

      expect(node.outcome).toBe('delivered');
      expect(node.notice).toMatchObject({ via: 'notify', silent: true });
      expect(asked).toEqual([assigned(A, 'e-1')]);
      expect(node.logger.records).toEqual([]);
    },
  );

  test.each([
    ['false', (): boolean => false],
    ['промис false', async (): Promise<boolean> => false],
  ] as const)('quiet ответил %s — со звуком', async (_, quiet) => {
    const node = await delivered(quiet);

    expect(node.outcome).toBe('delivered');
    expect(node.notice).toBeDefined();
    expect(node.notice).not.toHaveProperty('silent');
  });

  test('порта quiet нет — со звуком', async () => {
    const node = await delivered();

    expect(node.notice).toBeDefined();
    expect(node.notice).not.toHaveProperty('silent');
  });

  test.each([
    [
      'бросок',
      () => {
        throw new RangeError('час получателя Сыр');
      },
    ],
    [
      'отказ промиса',
      async () => {
        throw new RangeError('час получателя Сыр');
      },
    ],
  ] as const)(
    '%s quiet — уведомление дошло со звуком, warn без данных',
    async (_, quiet) => {
      const node = await delivered(quiet);

      expect(node.outcome).toBe('delivered');
      expect(node.notice).toBeDefined();
      expect(node.notice).not.toHaveProperty('silent');
      expect(node.logger.records).toEqual([
        {
          level: 'warn',
          source: 'chat-ui',
          message: CONVERSATION_TEXTS.quietFailed,
          meta: { messenger: 'memory-editing', name: 'RangeError' },
        },
      ]);
    },
  );

  test('повтор по событию при quiet — repeat, второй вести нет', async () => {
    const w = world();
    const node = w.node({ quiet: () => true });
    await node.conversations.receive(w.signals.enter('start'));

    const outcomes = [
      await node.conversations.deliver(assigned(A, 'e-1')),
      await node.conversations.deliver(assigned(A, 'e-1')),
    ];

    expect(outcomes).toEqual(['delivered', 'repeat']);
    expect(notices(node.messenger)).toHaveLength(1);
  });

  test('зависшее решение quiet не держит беседу получателя', async () => {
    const w = world();
    const held = Promise.withResolvers<boolean>();
    const node = w.node({ quiet: () => held.promise });
    const outcome = node.conversations.deliver(assigned(A, 'e-1'));

    await node.conversations.receive(w.signals.enter('start'));

    expect(node.messenger.journal.length).toBeGreaterThan(0);
    expect(notices(node.messenger)).toEqual([]);
    held.resolve(true);
    await expect(outcome).resolves.toBe('delivered');
  });
});
