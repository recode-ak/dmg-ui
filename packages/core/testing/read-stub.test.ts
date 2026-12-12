import { describe, expect, test } from 'bun:test';
import { CoreErrors, ok } from 'dmg-core';
import {
  ListAssignedTasksUcDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import { TASK_A, TaskAssignedNotificationCode } from 'dmg-ui/example';
import { ReadStub } from './read-stub';

// Подставное чтение для кода уведомления и `load` экрана (D-UI-172): ответ
// по UC задаёт тест, вызовы записываются; порт `read` подходит любому Def.

const payload = { taskId: TASK_A, ownerId: 'u-owner', assigneeId: 'u-a' };

describe('ReadStub', () => {
  test('код уведомления читает заданный ответ; вызов записан с входом', async () => {
    const stub = new ReadStub().answer(ListAssignedTasksUcDef, ok([]));

    const loaded = await new TaskAssignedNotificationCode().load({
      payload,
      read: stub.read,
    });

    expect(loaded.ok).toBe(false);
    expect(stub.calls).toEqual([{ uc: 'listAssignedTasks', input: {} }]);
  });

  test('отказ UC — ответ err как есть', async () => {
    const refusal = CoreErrors.UNAUTHORIZED.err({ callerKind: 'person' });
    const stub = new ReadStub().answer(ListAssignedTasksUcDef, refusal);

    const loaded = await new TaskAssignedNotificationCode().load({
      payload,
      read: stub.read,
    });

    expect(loaded).toEqual(refusal);
  });

  test('UC без ответа — бросок с именем UC', async () => {
    const stub = new ReadStub();

    await expect(stub.read(ListTasksUcDef, {})).rejects.toThrow(
      'ReadStub: нет ответа на listTasks',
    );
  });

  test('ответ — по типу выхода UC (TST-10)', () => {
    // @ts-expect-error — выход listAssignedTasks — массив задач, не строка
    new ReadStub().answer(ListAssignedTasksUcDef, ok('не задачи'));
  });
});
