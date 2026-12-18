import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import { UiScene } from '../../testing/ui-arch';
import {
  envelopeOf,
  STUB_PEOPLE,
  StubDelivery,
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import type { AnyNotificationDef } from '../manifest/notification-def';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import { NotificationCode } from '../runtime/notification-code';
import { ModuleApiDispatch } from './module-api-dispatch';
import { UiNotifier } from './ui-notifier';

// Действия-ссылки уведомления (D-UI-168): адрес — по пути `link` в данных
// получателя; непустые адреса идут в `outlinks` доставки в порядке Def,
// пустых нет; ключа `outlinks` без адресов нет. Вход UC — только у действий
// с UC.

const ASSIGNEE = testUuid(7);
const TASK = testUuid(3);
const INVITE = 'example.org/join/1';
const TALK = 'example.org/talk/1';

const assigned = envelopeOf(
  TaskEvents.assigned,
  { taskId: TASK, ownerId: testUuid(1), assigneeId: ASSIGNEE },
  'e-1',
  'r-assign',
);

const address = v.optional(v.nullable(v.string()));

/** Уведомление: ссылки `join` и `talk` вокруг действия с UC `complete`. */
const inviteNote = UiScene.notification('invite', {
  data: v.object({ invite: address, talk: address }),
  actions: {
    join: {
      label: 'Войти',
      description: 'Приглашение в группу.',
      link: 'invite',
    },
    complete: {
      label: 'Выполнить',
      description: 'Выполняет задачу.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово.',
    },
    talk: {
      label: 'Обсудить',
      description: 'Обсуждение задачи.',
      link: 'talk',
    },
  },
});

/** Код отдаёт данные как есть. */
class DataCode extends NotificationCode<AnyNotificationDef> {
  constructor(private readonly data: unknown) {
    super();
  }

  override async load() {
    return ok(this.data);
  }
}

const notify = async (data: unknown) => {
  const scene = new UiScene({ screens: [], notifications: [inviteNote] });
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const delivery = new StubDelivery();
  const observer = new MemoryUiObserver();
  new UiNotifier({
    app: scene.app,
    codes: AppCodeLoaders.of(scene.app, [
      CodeLoaders.of(scene.module, [
        CodeLoader.notification(inviteNote, async () => new DataCode(data)),
      ]),
    ]),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, new StubTransport(), logger),
    ]),
    people: STUB_PEOPLE,
    callers: new StubRecipientCallers(),
    delivery,
    observer,
    context: { bus, logger },
  }).start();
  bus.publish(assigned);
  await bus.delivered();
  return { delivery, observer, logger };
};

describe('UiNotifier — действия-ссылки', () => {
  test('адреса по путям — outlinks в порядке Def; вход UC — только у действия с UC', async () => {
    const { delivery } = await notify({ invite: INVITE, talk: TALK });

    expect(delivery.delivered).toMatchObject([
      {
        actions: [{ name: 'complete', input: { taskId: TASK } }],
        outlinks: [
          { name: 'join', link: INVITE },
          { name: 'talk', link: TALK },
        ],
      },
    ]);
  });

  test('пустой адрес у одной ссылки — в outlinks только заполненная', async () => {
    const { delivery } = await notify({ invite: '', talk: TALK });

    expect(delivery.delivered).toMatchObject([
      { outlinks: [{ name: 'talk', link: TALK }] },
    ]);
  });

  test.each<[string, unknown]>([
    ['пустая строка', { invite: '', talk: '' }],
    ['null', { invite: null, talk: null }],
    ['нет поля', {}],
  ])(
    'адресов нет (%s) — ключа outlinks нет, доставка есть',
    async (_, data) => {
      const { delivery } = await notify(data);

      expect(delivery.delivered).toHaveLength(1);
      expect(delivery.delivered[0]).not.toHaveProperty('outlinks');
    },
  );

  test('в записях наблюдателя и логе адреса нет', async () => {
    const { observer, logger } = await notify({ invite: INVITE, talk: TALK });

    expect(JSON.stringify(observer.records)).not.toContain(INVITE);
    expect(JSON.stringify(logger.records)).not.toContain(INVITE);
  });
});
