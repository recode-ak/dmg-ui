import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ListAssignedTasksUcDef, TaskErrors } from 'dmg-core/testing/example';
import type { NotificationPayloadOf } from 'dmg-ui';
import { ReadStub } from 'dmg-ui/testing';
import {
  OWNER,
  TASK_A,
  type TaskCompletedNotificationDef,
} from '../../../../platform/ui';
import {
  ASSIGNER,
  exampleTask,
} from '../../../../platform/ui/todo/shared/example-tasks';
import { TaskCompletedNotificationCode } from './task-completed.ncode';

// Код уведомления «поручение выполнено»: название — из поручений получателя;
// задачу уже убрали в архив — отказ, а не «не нужно» (D-UI-235).

const PLACE = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

const payload: NotificationPayloadOf<typeof TaskCompletedNotificationDef> = {
  taskId: TASK_A,
  ownerId: ASSIGNER,
};

const load = (tasks: ReturnType<typeof exampleTask>[]) =>
  new TaskCompletedNotificationCode().load(
    new ReadStub()
      .answer(ListAssignedTasksUcDef, ok(tasks))
      .notificationContext({ payload, place: PLACE }),
  );

describe('TaskCompletedNotificationCode', () => {
  test('задача среди поручений — её название', async () => {
    const task = exampleTask(TASK_A, 'Сыр', 'done', {
      ownerId: ASSIGNER,
      assigneeId: OWNER,
    });

    expect(await load([task])).toEqual(ok({ title: 'Сыр' }));
  });

  test('задачи среди поручений нет — отказ TASK_NOT_FOUND: писать есть о чём, название не прочитано', async () => {
    expect(await load([])).toEqual(
      TaskErrors.NOT_FOUND.err({ taskId: TASK_A }),
    );
  });
});
