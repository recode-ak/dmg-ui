import { describe, expect, test } from 'bun:test';
import { Trace, UseCaseDef } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CreateTaskUcDef,
  ExampleApp,
  type ExampleUser,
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
  type PersonPlaces,
  type UcDispatch,
  type UcRequest,
  UiServer,
} from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { PlainText } from '../message/plain-text';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import type { ConversationStore } from './conversation-store.types';
import { Conversations } from './conversations';
import { MemoryConversationStore } from './memory-conversation-store';

// Отметка дела на узле бесед: запись в хранилище — до вызова UC, и новый узел
// на том же хранилище дела второй раз не зовёт. Мир — учебное приложение за
// сервером UI; «перезапуск» — новый узел в том же чате.

const A = testUuid(1);
const PEER = 'peer-a';
const SENDER = 'sender-a';
const tmp = useTempDir('dmg-ui-deed-mark-');
const COMPLETE = 'completeTask';

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Бэкенд: считает вызовы и может задержать вызов `completeTask` до `release`. */
class HeldDispatch implements UcDispatch<ExampleUser> {
  readonly calls: string[] = [];
  private gate:
    | { readonly reached: () => void; readonly open: Promise<void> }
    | undefined;

  constructor(private readonly inner: UcDispatch<ExampleUser>) {}

  hold() {
    const reached = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.gate = { reached: reached.resolve, open: open.promise };
    return { reached: reached.promise, release: open.resolve };
  }

  /** Сколько раз дело ушло в бэкенд. */
  deeds(): number {
    return this.calls.filter((name) => name === COMPLETE).length;
  }

  async dispatch(request: UcRequest<ExampleUser>) {
    this.calls.push(request.uc.name);
    const gate = this.gate;
    if (gate !== undefined && request.uc.name === COMPLETE) {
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

/** Мир с задачей «Хлеб»: узлы бесед на одном бэкенде и в одном чате. */
const world = async () => {
  const bus = new AwaitingBus();
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { bus, logger: new MemoryLogger(), clock: () => T0 },
  );
  const backend = new HeldDispatch(new ApiAppDispatch(example.api));
  const server = new UiServer({
    set: ExampleUiSetDef,
    dispatch: backend,
    context: { bus, logger: new MemoryLogger() },
  });
  const trace = Trace.fromRequest({ requestId: 'r-api-1' });
  const caller = await example.callers.resolve(A, trace);
  if (!caller.ok) throw new Error('вызывающий не найден');
  const created = await example.api.dispatchByName(
    'todo',
    UseCaseDef.commandOf(CreateTaskUcDef, { title: 'Хлеб' }),
    caller.value,
    trace,
  );
  if (!created.ok) throw new Error('createTask не исполнен');
  const { taskId } = v.parse(v.object({ taskId: v.string() }), created.value);
  await bus.delivered();

  const app = cardApp(taskId);
  const messenger = MemoryMessenger.editing();
  let epoch = 0;
  const node = (store: ConversationStore) => {
    const logger = new MemoryLogger();
    const conversations = new Conversations({
      app,
      codes: exampleCodes({}, app),
      server,
      views: exampleDialogViews(app),
      observer: new MemoryUiObserver(),
      messenger,
      store,
      logger,
      people: async () => A,
      peers: async () => PEER,
      callers: example.callers,
      places,
      epochs: () => `e${String(++epoch).padStart(4, '0')}`,
    });
    return { conversations, logger };
  };

  let ids = 0;
  const head = () => ({ id: `sig-${++ids}`, peer: PEER, sender: SENDER });
  const enter = (): ConversationSignal => ({
    ...head(),
    kind: 'enter',
    entry: 'card',
  });
  const press = (ref: string): ConversationSignal => ({
    ...head(),
    kind: 'press',
    ref,
    press: `p-${ids}`,
  });

  /** Ссылка кнопки `label` из самого свежего сообщения чата, где она есть. */
  const refOf = (label: string): string => {
    for (const line of [...messenger.chat(PEER)].reverse()) {
      const option = line.message.options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
    }
    throw new Error(`нет варианта «${label}»`);
  };

  /** Уведомление «назначена задача» с кнопкой «Выполнить» — ссылка кнопки. */
  const notify = async (conversations: Conversations<ExampleUser>) => {
    await conversations.deliver({
      notification: 'exampleUi/todo/taskAssigned',
      recipient: A,
      data: { title: 'Хлеб' },
      links: [],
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
    });
    return refOf('Выполнить');
  };

  return { backend, messenger, node, enter, press, refOf, notify };
};

type World = Awaited<ReturnType<typeof world>>;

const snapshotOf = async (
  store: ConversationStore,
): Promise<ConversationSnapshot> =>
  v.parse(ConversationSnapshotSchema, await store.load(PEER));

/** Узел с открытой карточкой на `store` и сигнал нажатия «Выполнить». */
const opened = async (w: World, store: ConversationStore) => {
  const node = w.node(store);
  await node.conversations.receive(w.enter());
  return { ...node, deed: w.press(w.refOf('Выполнить')) };
};

/** Хранилище, которое бросает на записях снимка, подходящего под `arm`. */
const flaky = (inner: MemoryConversationStore) => {
  let failing: (snapshot: ConversationSnapshot) => boolean = () => false;
  const store: ConversationStore = {
    load: (peer) => inner.load(peer),
    save: async (peer, snapshot) => {
      if (failing(v.parse(ConversationSnapshotSchema, snapshot)))
        throw new Error('save-mark');
      await inner.save(peer, snapshot);
    },
  };
  const arm = (next: typeof failing) => {
    failing = next;
  };
  return { store, arm };
};

/**
 * Узел посреди дела: хранилище таким, каким оно было в момент вызова UC. Дело
 * ещё не ответило — `finish` отпускает его, чтобы узел можно было забыть.
 */
const crashedAt = async (w: World) => {
  const store = new MemoryConversationStore();
  const node = await opened(w, store);
  const gate = w.backend.hold();
  const running = node.conversations.receive(node.deed);
  await gate.reached;
  const frozen = new MemoryConversationStore();
  frozen.put(PEER, structuredClone(await store.load(PEER)));
  const finish = async () => {
    gate.release();
    await running;
  };
  return { frozen, deed: node.deed, finish };
};

describe('Conversations — отметка дела', () => {
  test('к вызову дела в хранилище уже лежит отметка экрана', async () => {
    const w = await world();
    const store = new MemoryConversationStore();
    const node = await opened(w, store);
    const gate = w.backend.hold();
    const running = node.conversations.receive(node.deed);
    await gate.reached;

    const marked = await snapshotOf(store);
    gate.release();
    await running;

    expect(marked.screen?.doubt).toEqual({ unsure: true });
    expect(marked.seen).not.toContain(node.deed.id);
    expect((await snapshotOf(store)).screen?.doubt).toBeUndefined();
    expect((await snapshotOf(store)).seen).toContain(node.deed.id);
  });

  test('к вызову дела в хранилище уже лежит отметка уведомления', async () => {
    const w = await world();
    const store = new MemoryConversationStore();
    const node = w.node(store);
    await node.conversations.receive(w.enter());
    const ref = await w.notify(node.conversations);
    const deed = w.press(ref);
    const gate = w.backend.hold();
    const running = node.conversations.receive(deed);
    await gate.reached;

    const marked = await snapshotOf(store);
    gate.release();
    await running;

    expect(marked.refs.find((entry) => entry.ref === ref)).toMatchObject({
      begun: true,
    });
    expect(marked.seen).not.toContain(deed.id);
  });

  test('узел упал посреди дела: тот же апдейт и новое нажатие на новом узле — второго дела нет', async () => {
    const w = await world();
    const { frozen, deed, finish } = await crashedAt(w);
    const next = w.node(frozen);

    await next.conversations.receive(deed);
    await next.conversations.receive(
      w.press(deed.kind === 'press' ? deed.ref : ''),
    );
    const deeds = w.backend.deeds();
    await finish();

    expect(deeds).toBe(1);
  });

  test('дело ответило, итоговая запись не удалась: на новом узле повтор апдейта проверяет', async () => {
    const w = await world();
    const inner = new MemoryConversationStore();
    const { store, arm } = flaky(inner);
    const node = await opened(w, store);
    // Падает только итоговая запись: в ней сигнал дела уже отмечен пришедшим.
    arm((snapshot) => snapshot.seen.includes(node.deed.id));

    await node.conversations.receive(node.deed);
    const next = w.node(inner);
    const from = w.messenger.journal.length;
    await next.conversations.receive(node.deed);

    expect(w.backend.deeds()).toBe(1);
    const said = w.messenger.journal
      .slice(from)
      .flatMap((entry) =>
        entry.op === 'sent' || entry.op === 'edited'
          ? [PlainText.of(entry.message.text)]
          : [],
      );
    expect(said.join('\n')).toContain(CONVERSATION_TEXTS.checked);
  });

  test('хранилище бросило на отметке: дело исполнено, ошибки записи в логе, следующий сигнал работает', async () => {
    const w = await world();
    const inner = new MemoryConversationStore();
    const { store, arm } = flaky(inner);
    const node = await opened(w, store);
    arm(() => true);

    await node.conversations.receive(node.deed);

    expect(w.backend.deeds()).toBe(1);
    const failures = node.logger.records.filter(
      (record) => record.message === CONVERSATION_TEXTS.saveFailed,
    );
    expect(failures).toHaveLength(2);
    arm(() => false);
    await node.conversations.receive(w.enter());
    expect((await snapshotOf(inner)).screen).toBeDefined();
  });

  test('запись отметки не ждёт очереди собеседника', async () => {
    const w = await world();
    const node = await opened(w, new MemoryConversationStore());

    await node.conversations.receive(node.deed);

    expect(w.backend.deeds()).toBe(1);
  });
});

// Ошибка на месте: тест `failing` описывает нужное поведение, разбор —
// `work/archive/2027-01-02-bot-errors/spec.md`.
describe('Conversations — отметка не записалась, узел упал (DEBT-UI-18)', () => {
  /** Хранилище бросает и на отметке, и на итоге: новый узел о деле не знает. */
  const forgotten = async (kind: 'screen' | 'notice') => {
    const w = await world();
    const inner = new MemoryConversationStore();
    const { store, arm } = flaky(inner);
    const node = await opened(w, store);
    const deed =
      kind === 'screen'
        ? node.deed
        : w.press(await w.notify(node.conversations));
    arm(() => true);
    await node.conversations.receive(deed);
    expect(w.backend.deeds()).toBe(1);
    await w.node(inner).conversations.receive(deed);
    return w.backend.deeds();
  };

  test.failing('кнопка уведомления: повтор апдейта дела не зовёт', async () => {
    expect(await forgotten('notice')).toBe(1);
  });

  // Дело сменило вид, отпечаток показанного не совпал — прежняя кнопка мертва.
  test('кнопка экрана, дело сменило вид: повтор апдейта дела не зовёт', async () => {
    expect(await forgotten('screen')).toBe(1);
  });
});
