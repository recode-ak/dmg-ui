import { describe, expect, spyOn, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok, type SerializedResult } from 'dmg-core';
import {
  GetTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import type { UcCall } from 'dmg-ui';
import { TASK_A, taskState } from 'dmg-ui/example';
import { StubUcPort } from './ui-runtime.fixture';

// Ответ стаба порта UC (R-65, R-54 п. 2): тип — выход UC, успех сверяется
// схемой выхода; ошибка — любая сериализованная.

const TASK = taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open' });

const callOf = (uc: string): UcCall => ({
  module: 'todo',
  uc,
  input: {},
  requestId: 'r-1',
});

/** Значение мимо типа — так ответ не по схеме доходит до стаба в тесте продукта. */
const loose = <T>(value: unknown): T => value as T;

describe('StubUcPort: ответ по выходу UC', () => {
  test('ответ по схеме — call отдаёт его как есть, статический и функция', async () => {
    const stub = new StubUcPort()
      .answer(GetTaskUcDef, ok(TASK))
      .answer(ListTasksUcDef, () => ok([TASK]));

    expect(await stub.call(callOf('getTask'))).toEqual(ok(TASK));
    expect(await stub.call(callOf('listTasks'))).toEqual(ok([TASK]));
  });

  test('тип: успех без обязательного поля выхода не компилируется (TST-10)', () => {
    const { ownerId: _, ...withoutOwner } = TASK;
    expect(() =>
      // @ts-expect-error — выход getTask требует ownerId
      new StubUcPort().answer(GetTaskUcDef, ok(withoutOwner)),
    ).toThrow();
  });

  test('тип: функция с выходом не того UC не компилируется (TST-10)', () => {
    // @ts-expect-error — выход listTasks — список задач, не задача
    new StubUcPort().answer(ListTasksUcDef, () => ok(TASK));
  });

  test('успех не по схеме выхода — бросок в answer с именем UC и путём поля', () => {
    expect(() =>
      new StubUcPort().answer(
        GetTaskUcDef,
        ok({ ...TASK, ownerId: 'not-a-uuid' }),
      ),
    ).toThrow(/^StubUcPort: ответ getTask не по схеме выхода: ownerId: /);
  });

  test('несколько полей не по схеме — замечания через «; »', () => {
    expect(() =>
      new StubUcPort().answer(
        GetTaskUcDef,
        ok({
          ...TASK,
          ownerId: loose<string>(42),
          version: loose<number>('1'),
        }),
      ),
    ).toThrow(/version: [^;]+; ownerId: /);
  });

  test('успех не по схеме из функции — call отвергается с тем же текстом', async () => {
    const stub = new StubUcPort().answer(ListTasksUcDef, () =>
      ok([{ ...TASK, status: loose<'open'>('lost') }]),
    );

    const printed = spyOn(console, 'error').mockImplementation(() => {});

    await expect(stub.call(callOf('listTasks'))).rejects.toThrow(
      /^StubUcPort: ответ listTasks не по схеме выхода: 0\.status: /,
    );
    expect(printed.mock.calls).toEqual([
      [expect.stringMatching(/^StubUcPort: ответ listTasks .*0\.status: /)],
    ]);
    printed.mockRestore();
  });

  test('успех по схеме — выход схемы: лишний ключ срезан, как у настоящего UC', async () => {
    const stub = new StubUcPort().answer(
      GetTaskUcDef,
      ok({ ...TASK, extra: 1 }),
    );

    expect(await stub.call(callOf('getTask'))).toEqual(ok(TASK));
  });

  test('ошибка с кодом не из errors UC и не ошибка ядра — бросок с кодом', async () => {
    const foreign = err({ code: 'FOREIGN_CODE', kind: 'not_found' as const });

    expect(() => new StubUcPort().answer(GetTaskUcDef, foreign)).toThrow(
      'StubUcPort: ответ getTask — ошибка FOREIGN_CODE не из errors UC и не ошибка ядра',
    );
    const printed = spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      new StubUcPort()
        .answer(GetTaskUcDef, () => foreign)
        .call(callOf('getTask')),
    ).rejects.toThrow('ошибка FOREIGN_CODE не из errors UC');
    printed.mockRestore();
  });

  test('ошибка из errors UC — ответ, как есть', async () => {
    const missing = err(
      ErrorDef.serialize(TaskErrors.NOT_FOUND.make({ taskId: TASK_A })),
    );
    const stub = new StubUcPort().answer(GetTaskUcDef, missing);

    expect(await stub.call(callOf('getTask'))).toEqual(missing);
  });

  test('общая ошибка ядра (не из errors UC) — ответ, как есть', async () => {
    const denied = err(
      ErrorDef.serialize(
        CoreErrors.ACCESS_DENIED.make({
          rule: 'canManage',
          denyMessage: 'Нет доступа.',
        }),
      ),
    ) satisfies SerializedResult;
    const stub = new StubUcPort().answer(GetTaskUcDef, denied);

    expect(await stub.call(callOf('getTask'))).toEqual(denied);
  });

  test('hold: отпущенный не по схеме — call отвергается, по схеме — отдаёт', async () => {
    const printed = spyOn(console, 'error').mockImplementation(() => {});
    const stub = new StubUcPort();
    const release = stub.hold(GetTaskUcDef);
    const pending = stub.call(callOf('getTask'));
    release(ok({ ...TASK, version: loose<number>('1') }));
    await expect(pending).rejects.toThrow(
      /^StubUcPort: ответ getTask не по схеме выхода: version: /,
    );
    printed.mockRestore();

    const next = new StubUcPort();
    const ready = next.hold(GetTaskUcDef);
    const answered = next.call(callOf('getTask'));
    ready(ok(TASK));
    expect(await answered).toEqual(ok(TASK));
  });

  test('текст броска не несёт значения поля с F.sensitive (ERR-07)', () => {
    const secret = 987654;
    let message = '';
    try {
      new StubUcPort().answer(
        GetTaskUcDef,
        ok({ ...TASK, title: loose<string>(secret) }),
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toStartWith(
      'StubUcPort: ответ getTask не по схеме выхода: title: ',
    );
    expect(message).not.toContain(String(secret));
  });
});
