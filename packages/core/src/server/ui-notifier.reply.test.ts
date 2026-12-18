import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import { OWNER, TASK_A } from 'dmg-ui/example';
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

// `reply` действия уведомления с подстановками `{путь}` (D-UI-175): текст
// заполняется при доставке из данных получателя; ключ `reply` — только у
// текста с подстановкой.

const ASSIGNEE = testUuid(7);

const notification = UiScene.notification('remind', {
  data: v.object({ who: v.pipe(v.string(), v.description('Кто')) }),
  actions: {
    accept: {
      label: 'Принять',
      description: 'Принимает задачу.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Принято: {who}.',
    },
    done: {
      label: 'Выполнить',
      description: 'Выполняет задачу.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово.',
    },
  },
});

class RemindCode extends NotificationCode<AnyNotificationDef> {
  override async load() {
    return ok({ who: 'Айгерим' });
  }
}

const scene = new UiScene({ screens: [], notifications: [notification] });

const deliver = async () => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const delivery = new StubDelivery();
  new UiNotifier({
    app: scene.app,
    codes: AppCodeLoaders.of(scene.app, [
      CodeLoaders.of(scene.module, [
        CodeLoader.notification(notification, async () => new RemindCode()),
      ]),
    ]),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, new StubTransport(), logger),
    ]),
    people: STUB_PEOPLE,
    callers: new StubRecipientCallers(),
    delivery,
    observer: new MemoryUiObserver(),
    context: { bus, logger },
  }).start();
  bus.publish(
    envelopeOf(
      TaskEvents.assigned,
      { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
      'e-1',
      'r-assign',
    ),
  );
  await bus.delivered();
  return delivery;
};

describe('UiNotifier — reply с подстановками', () => {
  test('текст с подстановкой заполнен из данных получателя; без подстановки — ключа нет', async () => {
    const delivery = await deliver();

    expect(delivery.delivered).toEqual([
      expect.objectContaining({
        actions: [
          {
            name: 'accept',
            input: { taskId: TASK_A },
            reply: 'Принято: Айгерим.',
          },
          { name: 'done', input: { taskId: TASK_A } },
        ],
      }),
    ]);
  });
});
