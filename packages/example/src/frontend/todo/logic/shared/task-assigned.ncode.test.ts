import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ListAssignedTasksUcDef, TaskErrors } from 'dmg-core/testing/example';
import type { NotificationPayloadOf } from 'dmg-ui';
import { ReadStub } from 'dmg-ui/testing';
import {
  OWNER,
  TASK_A,
  TaskAssignedNotificationDef,
} from '../../../../platform/ui';
import {
  ASSIGNER,
  exampleTask,
} from '../../../../platform/ui/todo/shared/example-tasks';
import { TaskAssignedNotificationCode } from './task-assigned.ncode';
import { TaskPage } from './task-page';

// Код уведомления «назначена задача»: название — из поручений получателя,
// адрес задачи — для ссылки. Чтение подставное (`ReadStub`), контекст `load`
// собирает стаб (`notificationContext`), payload — по типу события Def, без
// приведения.

/** Место получателя (R-69): у уведомления человеку оно в контексте `load`. */
const PLACE = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

const payload: NotificationPayloadOf<typeof TaskAssignedNotificationDef> = {
  taskId: TASK_A,
  ownerId: ASSIGNER,
  assigneeId: OWNER,
};

describe('TaskAssignedNotificationCode', () => {
  test('задача среди поручений — название и адрес задачи', async () => {
    const stub = new ReadStub().answer(
      ListAssignedTasksUcDef,
      ok([
        exampleTask(TASK_A, 'Хлеб', 'open', {
          ownerId: ASSIGNER,
          assigneeId: OWNER,
        }),
      ]),
    );

    const loaded = await new TaskAssignedNotificationCode().load(
      stub.notificationContext({ payload, place: PLACE }),
    );

    expect(loaded).toEqual(
      ok({ title: 'Хлеб', taskUrl: TaskPage.url(TASK_A) }),
    );
    expect(stub.calls).toEqual([{ uc: 'listAssignedTasks', input: {} }]);
  });

  test('задачи нет среди поручений — TASK_NOT_FOUND, доставки нет', async () => {
    const stub = new ReadStub().answer(ListAssignedTasksUcDef, ok([]));

    const loaded = await new TaskAssignedNotificationCode().load(
      stub.notificationContext({ payload, place: PLACE }),
    );

    expect(loaded).toEqual(TaskErrors.NOT_FOUND.err({ taskId: TASK_A }));
  });
});

describe('TaskAssignedNotificationCode — заметка действия', () => {
  test('«Выполнить» исполнено — заметка completed с адресом задачи из входа UC: что ещё изменилось', () => {
    const value = new TaskAssignedNotificationCode().done({
      action: 'complete',
      input: { taskId: TASK_A },
      output: {},
    });

    expect(value).toEqual(
      TaskAssignedNotificationDef.notes.completed.with({
        taskUrl: TaskPage.url(TASK_A),
      }),
    );
    expect(TaskAssignedNotificationDef.notes.completed.text(value.data)).toBe(
      `🔗 В карточке задачи она тоже отмечена: ${TaskPage.url(TASK_A)}`,
    );
  });
});
