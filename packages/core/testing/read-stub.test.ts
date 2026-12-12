import { describe, expect, test } from 'bun:test';
import { CoreErrors, ok } from 'dmg-core';
import {
  ListAssignedTasksUcDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import { ReadStub } from './read-stub';

// Подставное чтение для кода уведомления и `load` экрана (D-UI-172): ответ
// по Def UC задаёт тест, вызовы записываются. Образец на коде уведомления —
// `task-assigned.ncode.test.ts` учебного проекта.

describe('ReadStub', () => {
  test('чтение отдаёт заданный ответ этого UC; вызов записан с входом', async () => {
    const stub = new ReadStub()
      .answer(ListAssignedTasksUcDef, ok([]))
      .answer(
        ListTasksUcDef,
        CoreErrors.UNAUTHORIZED.err({ callerKind: 'person' }),
      );

    expect(await stub.read(ListAssignedTasksUcDef, {})).toEqual(ok([]));
    expect(await stub.read(ListTasksUcDef, {})).toEqual(
      CoreErrors.UNAUTHORIZED.err({ callerKind: 'person' }),
    );
    expect(stub.calls).toEqual([
      { uc: 'listAssignedTasks', input: {} },
      { uc: 'listTasks', input: {} },
    ]);
  });

  test('UC без ответа — бросок с именем UC', async () => {
    await expect(new ReadStub().read(ListTasksUcDef, {})).rejects.toThrow(
      'ReadStub: нет ответа на listTasks',
    );
  });

  test('ответ — по типу выхода UC (TST-10)', () => {
    // @ts-expect-error — выход listAssignedTasks — массив задач, не строка
    new ReadStub().answer(ListAssignedTasksUcDef, ok('не задачи'));
  });
});
