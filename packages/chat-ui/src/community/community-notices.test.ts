import { describe, expect, test } from 'bun:test';
import { Trace } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { NotificationDef } from 'dmg-ui';
import type { DeliveredPlaceNotification } from 'dmg-ui/server';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import type { UndeliveredReason } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import { CommunityNotices } from './community-notices';

// Уведомление в место на подставном мессенджере (D-UI-143): текст — из
// представления уведомления, сообщение без вариантов уходит в тему
// `writeTopic` группы по `handles(community)`. Подгонка под `capabilities.text`
// — `MessageFit` (резка — `warn` без текста). Отсев повтора — по ключу
// `[notification, eventId, community, topic]`, ключ принимается после
// доставки: повтор после недоставки доходит. Недоставка и нет handle — `warn`
// без сообщества, темы и текста (ERR-07), не бросок.

const EDITING = MemoryMessenger.editing().capabilities;
const NODE = 'miniUi/todo/placeNote';
const OTHER_NODE = 'miniUi/todo/otherNote';
const GROUP = 'group-handle-1';
const COMMUNITY = 'students';
const TITLE = 'Поток 7';

const notification = <const N extends string>(name: N) =>
  NotificationDef.define({
    name,
    label: `Уведомление ${name}`,
    description: `Описание уведомления ${name}.`,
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

const PLACE_NOTE = notification('placeNote');
const OTHER_NOTE = notification('otherNote');
const scene = new UiScene({
  screens: [],
  notifications: [PLACE_NOTE, OTHER_NOTE],
});
const views = AppChatViews.of(scene.app, [
  ChatViews.of(scene.module, [
    NotificationPresenter.for(PLACE_NOTE, ({ title }) => `Завершён: ${title}`),
    NotificationPresenter.for(OTHER_NOTE, ({ title }) => `Другое: ${title}`),
  ]),
]);

/** Уведомление в место по событию `eventId`; `over` подменяет поля. */
const placed = (
  eventId: string,
  over: Partial<DeliveredPlaceNotification> = {},
): DeliveredPlaceNotification => ({
  notification: NODE,
  community: COMMUNITY,
  topic: 't1',
  data: { title: TITLE },
  cause: { event: TaskEvents.assigned.name, eventId },
  trace: Trace.fromEvent({ eventId, correlationId: 'r-1' }).toJSON(),
  ...over,
});

/** Сборка: тема `t1` создана в группе `GROUP`; `handles` знает только `COMMUNITY`. */
const setup = async (
  handles: (key: string) => Promise<string | undefined> = async (key) =>
    key === COMMUNITY ? GROUP : undefined,
) => {
  const messenger = MemoryMessenger.editing();
  await messenger.community?.createTopic(GROUP, 'Поток');
  const logger = new MemoryLogger();
  const notices = new CommunityNotices({ views, messenger, handles, logger });
  return { notices, messenger, logger };
};

/** Сообщения темы `topic` группы `GROUP`. */
const written = (messenger: MemoryMessenger, topic = 't1') =>
  messenger.topics(GROUP).find((line) => line.handle === topic)?.messages ?? [];

/** Логи не несут адреса места, текста и handle группы (ERR-07). */
const lacks = (logger: MemoryLogger, values: readonly string[]) => {
  const json = JSON.stringify(logger.records);
  for (const value of values) expect(json).not.toContain(value);
};

describe('CommunityNotices — доставка', () => {
  test('текст из представления — сообщением без вариантов в тему группы по handles(community); записей лога нет', async () => {
    const asked: string[] = [];
    const { notices, messenger, logger } = await setup(async (key) => {
      asked.push(key);
      return GROUP;
    });

    await notices.deliver(placed('e-1'));

    expect(asked).toEqual([COMMUNITY]);
    expect(written(messenger)).toStrictEqual([
      {
        kind: 'text',
        text: TextBuilder.of(`Завершён: ${TITLE}`),
        options: [],
      },
    ]);
    expect(messenger.journal.at(-1)).toMatchObject({
      op: 'topic',
      operation: 'writeTopic',
      community: GROUP,
      topic: 't1',
    });
    expect(logger.records).toEqual([]);
  });

  test('сообщение уходит именно в указанную тему: соседняя тема пуста', async () => {
    const { notices, messenger } = await setup();
    await messenger.community?.createTopic(GROUP, 'Другой поток');

    await notices.deliver(placed('e-1', { topic: 't2' }));

    expect(written(messenger, 't1')).toEqual([]);
    expect(written(messenger, 't2')).toHaveLength(1);
  });

  test('обычная доставка — не личный чат: ни show, ни notify собеседнику', async () => {
    const { notices, messenger } = await setup();

    await notices.deliver(placed('e-1'));

    expect(messenger.journal.map((entry) => entry.op)).toEqual([
      'topic',
      'topic',
    ]);
  });
});

describe('CommunityNotices — отсев повторов по [notification, eventId, community, topic]', () => {
  test('то же событие, уведомление и место — в тему один раз', async () => {
    const { notices, messenger } = await setup();

    await notices.deliver(placed('e-1'));
    await notices.deliver(placed('e-1'));

    expect(written(messenger)).toHaveLength(1);
  });

  test.each([
    ['другое событие', () => placed('e-2')],
    ['другая тема', () => placed('e-1', { topic: 't2' })],
    ['другое сообщество', () => placed('e-1', { community: 'mentors' })],
    ['другое уведомление', () => placed('e-1', { notification: OTHER_NODE })],
  ])('%s — доходит, ключ шире', async (_, second) => {
    const { notices, messenger } = await setup(async () => GROUP);
    await messenger.community?.createTopic(GROUP, 'Другой поток');

    await notices.deliver(placed('e-1'));
    await notices.deliver(second());

    const total =
      written(messenger, 't1').length + written(messenger, 't2').length;
    expect(total).toBe(2);
  });
});

describe('CommunityNotices — недоставка', () => {
  test.each(['blocked', 'unavailable', 'rejected'] as const)(
    'порт отказал (%s) — не бросок, warn с мессенджером, узлом и причиной без адреса места и текста; повтор того же события доходит',
    async (reason: UndeliveredReason) => {
      const { notices, messenger, logger } = await setup();
      messenger.failNext(reason);

      await notices.deliver(placed('e-1'));

      expect(written(messenger)).toEqual([]);
      expect(logger.records).toHaveLength(1);
      expect(logger.records[0]).toMatchObject({
        level: 'warn',
        source: 'chat-ui',
        meta: { messenger: EDITING.name, notification: NODE, reason },
      });
      lacks(logger, [COMMUNITY, GROUP, 't1', TITLE]);

      await notices.deliver(placed('e-1'));

      expect(written(messenger)).toHaveLength(1);
    },
  );

  test('тема удалена, а уведомление пришло — rejected: warn без данных, не бросок', async () => {
    const { notices, messenger, logger } = await setup();
    await messenger.community?.deleteTopic(GROUP, 't1');

    await notices.deliver(placed('e-1'));

    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      meta: { notification: NODE, reason: 'rejected' },
    });
    lacks(logger, [COMMUNITY, GROUP, 't1', TITLE]);
  });
});

describe('CommunityNotices — нет handle группы', () => {
  test.each([
    ['handles вернул undefined', async () => undefined],
    ['handles вернул пустую строку', async () => ''],
  ])(
    '%s — пропуск: в тему не пишет, warn без адреса места; не бросок',
    async (_, handles) => {
      const { notices, messenger, logger } = await setup(handles);

      await notices.deliver(placed('e-1'));

      expect(written(messenger)).toEqual([]);
      expect(
        messenger.journal.some(
          (entry) => entry.op === 'topic' && entry.operation === 'writeTopic',
        ),
      ).toBe(false);
      expect(logger.records).toHaveLength(1);
      expect(logger.records[0]).toMatchObject({
        level: 'warn',
        source: 'chat-ui',
        meta: { messenger: EDITING.name, notification: NODE },
      });
      lacks(logger, [COMMUNITY, 't1', TITLE]);
    },
  );

  test('пропуск не принимает ключ: когда handle появился, повтор того же события доходит', async () => {
    let handle: string | undefined;
    const { notices, messenger } = await setup(async () => handle);

    await notices.deliver(placed('e-1'));
    handle = GROUP;
    await notices.deliver(placed('e-1'));

    expect(written(messenger)).toHaveLength(1);
  });
});

describe('CommunityNotices — подгонка под лимит текста', () => {
  const LONG = 'я'.repeat(5000);

  test('текст длиннее capabilities.text — в тему уходит обрезанное по лимиту, одна запись warn с мессенджером, узлом и лимитом без текста', async () => {
    const { notices, messenger, logger } = await setup();

    await notices.deliver(placed('e-1', { data: { title: LONG } }));

    const [message] = written(messenger);
    expect(message).toBeDefined();
    const text = PlainText.of(message?.text ?? []);
    expect(text.length).toBeLessThanOrEqual(EDITING.text.max);
    expect(text.startsWith('Завершён: яяя')).toBe(true);
    expect(message?.options).toEqual([]);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      source: 'chat-ui',
      meta: { messenger: EDITING.name, notification: NODE, limit: 'text' },
    });
    lacks(logger, ['яяя', COMMUNITY, GROUP, 't1']);
  });

  test('текст ровно по лимиту — не обрезан, записей лога нет', async () => {
    const { notices, messenger, logger } = await setup();
    const prefix = 'Завершён: ';
    const exact = 'я'.repeat(EDITING.text.max - prefix.length);

    await notices.deliver(placed('e-1', { data: { title: exact } }));

    expect(PlainText.of(written(messenger)[0]?.text ?? [])).toBe(
      `${prefix}${exact}`,
    );
    expect(logger.records).toEqual([]);
  });
});
