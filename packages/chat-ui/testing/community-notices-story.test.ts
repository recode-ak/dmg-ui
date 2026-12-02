import { describe, expect, test } from 'bun:test';
import {
  type Caller,
  type Command,
  ok,
  type SerializedResult,
  type Trace,
} from 'dmg-core';
import { type CommandTransport, ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger } from 'dmg-core/testing';
import {
  type ExampleUser,
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import {
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  NotificationCode,
  NotificationDef,
  type NotificationLoadContext,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  CommunityNotices,
  NotificationPresenter,
  PlainText,
} from 'dmg-ui/chat-ui';
import { ModuleApiDispatch, UiNotifier } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0, UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from './index';

// Сквозной сценарий уведомления в место (D-UI-143): событие домена →
// `UiNotifier` читает query мест от системы → данные уведомления от системы →
// `CommunityNotices` → тема группы на подставном мессенджере. Без личного
// чата и без вызывающего-получателя. Поток без темы (пустой выход query)
// ничего не пишет; тема, которой уже нет, даёт `warn`, а не `error`.

const TASK = 'task-1';
const COMMUNITY = 'students';
const GROUP = 'group-handle-1';
const TITLE = 'Поток 7';

const PLACE = NotificationDef.define({
  name: 'placeNote',
  label: 'Поток завершён',
  description: 'Поток завершён — сообщение уходит в его тему.',
  event: TaskEvents.assigned,
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
  reads: [GetTaskAssigneeUcDef],
  data: v.object({ title: v.string() }),
});
const scene = new UiScene({ screens: [], notifications: [PLACE] });
const views = AppChatViews.of(scene.app, [
  ChatViews.of(scene.module, [
    NotificationPresenter.for(PLACE, ({ title }) => `Завершён: ${title}`),
  ]),
]);

class PlaceCode extends NotificationCode<typeof PLACE> {
  override async load({ read }: NotificationLoadContext<typeof PLACE>) {
    const assignee = await read(GetTaskAssigneeUcDef, { taskId: TASK });
    if (!assignee.ok) return assignee;
    return ok({ title: TITLE });
  }
}

/** Транспорт домена: `getTask` отдаёт места, остальное — пустой успех. */
class Transport implements CommandTransport<ExampleUser> {
  readonly names: string[] = [];

  constructor(private readonly rows: unknown) {}

  async send(
    _module: string,
    command: Command,
    _caller: Caller<ExampleUser>,
    _trace: Trace,
  ): Promise<SerializedResult> {
    this.names.push(command.uc);
    return ok(command.uc === 'getTask' ? this.rows : {});
  }
}

const assigned = (eventId: string) => ({
  name: TaskEvents.assigned.name,
  payload: { taskId: TASK, ownerId: 'owner-1', assigneeId: 'a-1' },
  eventId,
  occurredAt: T0,
  aggregateId: TASK,
  cause: { kind: 'request' as const, requestId: 'r-1' },
  correlationId: 'r-1',
});

/** Мир: тема `t1` создана в группе; `rows` — выход query мест. */
const world = async (rows: unknown) => {
  const messenger = MemoryMessenger.editing();
  await messenger.community?.createTopic(GROUP, 'Поток');
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const transport = new Transport(rows);
  const personal: unknown[] = [];
  const resolved: string[] = [];
  new UiNotifier({
    app: scene.app,
    codes: AppCodeLoaders.of(scene.app, [
      CodeLoaders.of(scene.module, [
        CodeLoader.notification(PLACE, async () => new PlaceCode()),
      ]),
    ]),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    callers: {
      resolve: async (uuid) => {
        resolved.push(uuid);
        throw new Error('получателя-человека у уведомления в место нет');
      },
    },
    delivery: {
      deliver: async (notification) => {
        personal.push(notification);
      },
    },
    places: new CommunityNotices({
      views,
      messenger,
      handles: async (key) => (key === COMMUNITY ? GROUP : undefined),
      logger,
    }),
    observer: new MemoryUiObserver(),
    context: { bus, logger },
  }).start();
  const emit = async (eventId: string) => {
    bus.publish(assigned(eventId));
    await bus.delivered();
  };
  return { messenger, logger, transport, personal, resolved, emit };
};

const topicTexts = (messenger: MemoryMessenger, topic = 't1') =>
  (
    messenger.topics(GROUP).find((line) => line.handle === topic)?.messages ??
    []
  ).map((message) => PlainText.of(message.text));

describe('уведомление в место — событие → query мест → тема группы', () => {
  test('событие потока с темой: текст представления лёг в тему, личного чата и вызывающего-получателя не было', async () => {
    const { messenger, transport, personal, resolved, emit } = await world([
      { community: COMMUNITY, topic: 't1' },
    ]);

    await emit('e-1');

    expect(topicTexts(messenger)).toEqual([`Завершён: ${TITLE}`]);
    expect(transport.names).toContain('getTask');
    expect(transport.names).toContain('getTaskAssignee');
    expect(personal).toEqual([]);
    expect(resolved).toEqual([]);
    expect(messenger.journal.some((entry) => entry.op === 'sent')).toBe(false);
  });

  test('поток без темы (пустой выход query) — в тему ничего, записей лога нет', async () => {
    const { messenger, logger, emit } = await world([]);

    await emit('e-1');

    expect(topicTexts(messenger)).toEqual([]);
    expect(logger.records).toEqual([]);
  });

  test('повтор того же события — в тему один раз; новое событие — второе сообщение', async () => {
    const { messenger, emit } = await world([
      { community: COMMUNITY, topic: 't1' },
    ]);

    await emit('e-1');
    await emit('e-1');
    expect(topicTexts(messenger)).toHaveLength(1);

    await emit('e-2');
    expect(topicTexts(messenger)).toHaveLength(2);
  });

  test('недоставка (порт отказал) — warn без адреса, ключ не принят: повтор события доходит', async () => {
    const { messenger, logger, emit } = await world([
      { community: COMMUNITY, topic: 't1' },
    ]);
    messenger.failNext('unavailable');

    await emit('e-1');
    expect(topicTexts(messenger)).toEqual([]);
    expect(logger.records.map((record) => record.level)).toEqual(['warn']);
    expect(JSON.stringify(logger.records)).not.toContain(COMMUNITY);

    await emit('e-1');
    expect(topicTexts(messenger)).toHaveLength(1);
  });

  test('тема удалена, а поток жив — warn, не error: уведомитель ничего не обрывает', async () => {
    const { messenger, logger, emit } = await world([
      { community: COMMUNITY, topic: 't1' },
    ]);
    await messenger.community?.deleteTopic(GROUP, 't1');

    await emit('e-1');

    expect(logger.records.map((record) => record.level)).toEqual(['warn']);
    const json = JSON.stringify(logger.records);
    expect(json).not.toContain(COMMUNITY);
    expect(json).not.toContain(GROUP);
    expect(json).not.toContain(TITLE);
  });
});
