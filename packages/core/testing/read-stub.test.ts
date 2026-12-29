import { describe, expect, test } from 'bun:test';
import { CoreErrors, err, ok } from 'dmg-core';
import {
  ListAssignedTasksUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  TASK_A,
  TaskAssignedNotificationCode,
  TaskCardScreenCode,
  type TaskCardScreenDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import { SocketDef } from '../src/manifest/socket-def';
import { PlugRefused } from '../src/screen/plug-refused';
import type { LoadContext } from '../src/screen/screen-code.types';
import { ReadStub } from './read-stub';

/** Место получателя уведомления человеку (R-69). */
const PLACE = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

// Подставное чтение для кода уведомления и `load` экрана (D-UI-172): ответ
// по Def UC задаёт тест, вызовы записываются; полный контекст `load` стаб
// собирает сам (R-36). Образец на коде уведомления —
// `task-assigned.ncode.test.ts` учебного проекта.

const payload = { taskId: TASK_A, ownerId: 'u-2', assigneeId: 'u-1' };
const place = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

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

  test('порт вкладов «без вкладов»: ключей нет, показа нет', async () => {
    const socket = SocketDef.define({
      name: 'part',
      label: 'Раздел',
      description: 'Место без вкладов.',
      given: v.object({}),
      texts: {},
      variants: 'any',
    });
    const { plugs } = new ReadStub();

    expect(plugs.keys(socket)).toEqual([]);
    expect(await plugs.show(socket, 'any', {})).toBeUndefined();
  });

  test('порт вкладов с заданными показами: ключи места по порядку, показ по ключу, given записан', async () => {
    const socket = SocketDef.define({
      name: 'part',
      label: 'Раздел',
      description: 'Место с показами.',
      given: v.object({ refs: v.string() }),
      texts: { title: { label: 'Заголовок', description: 'Строка.' } },
      variants: 'any',
    });
    const show = {
      plug: 'tasks',
      key: 'tasks',
      texts: { title: 'Новое дело' },
      variants: [],
      given: { refs: 'r1' },
      data: {},
    };
    const stub = new ReadStub()
      .answerShow(socket, 'tasks', show)
      .answerShow(socket, 'gone', undefined);

    expect(stub.plugs.keys(socket)).toEqual(['tasks', 'gone']);
    expect(await stub.plugs.show(socket, 'tasks', { refs: 'r1' })).toEqual(
      show,
    );
    expect(
      await stub.plugs.show(socket, 'gone', { refs: 'r1' }),
    ).toBeUndefined();
    expect(
      await stub.plugs.show(socket, 'other', { refs: 'r1' }),
    ).toBeUndefined();
    expect(stub.shown).toEqual([
      { socket: 'part', key: 'tasks', given: { refs: 'r1' } },
      { socket: 'part', key: 'gone', given: { refs: 'r1' } },
      { socket: 'part', key: 'other', given: { refs: 'r1' } },
    ]);
  });

  test('порт вкладов с заданным отказом: бросок PlugRefused, как у порта исполнителя; given записан', async () => {
    const socket = SocketDef.define({
      name: 'part',
      label: 'Раздел',
      description: 'Место с отказом вклада.',
      given: v.object({ refs: v.string() }),
      texts: {},
      variants: 'any',
    });
    const error = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' });
    const stub = new ReadStub().answerShow(socket, 'tasks', err(error));

    expect(stub.plugs.keys(socket)).toEqual(['tasks']);
    const fault = await stub.plugs
      .show(socket, 'tasks', { refs: 'r1' })
      .catch((caught: unknown) => caught);
    if (!(fault instanceof PlugRefused)) throw new Error('ждали PlugRefused');
    expect(fault.error).toBe(error);
    expect(fault.plug).toBe('tasks');
    expect(fault.message).toBe(`Вклад tasks: отказ чтения ${error.code}`);
    expect(stub.shown).toEqual([
      { socket: 'part', key: 'tasks', given: { refs: 'r1' } },
    ]);
  });

  test('контекст уведомления: payload и место теста, read и plugs стаба — тест не собирает литерал', async () => {
    const stub = new ReadStub().answer(ListAssignedTasksUcDef, ok([]));
    const place = PLACE;
    const ctx = stub.notificationContext({ payload, place });

    expect(ctx.payload).toBe(payload);
    expect(ctx.place).toBe(place);
    expect(ctx.read).toBe(stub.read);
    expect(ctx.plugs).toBe(stub.plugs);
    expect(
      await new TaskAssignedNotificationCode().load(
        stub.notificationContext({ payload, place }),
      ),
    ).toEqual(ok(undefined));
    expect(stub.calls).toEqual([{ uc: 'listAssignedTasks', input: {} }]);
  });

  test('контекст уведомления: Def — из ожидаемого типа, payload по событию (TST-10)', () => {
    const code = new TaskAssignedNotificationCode();
    const stub = new ReadStub();
    // Вызовы не исполняются: проверка — только тип.
    const partial = () =>
      code.load(
        stub.notificationContext({
          // @ts-expect-error — без ownerId и assigneeId payload не по событию Def
          payload: { taskId: TASK_A },
          place: PLACE,
        }),
      );
    const extra = () =>
      code.load(
        stub.notificationContext({
          // @ts-expect-error — поля taskid в payload события нет
          payload: { ...payload, taskid: 1 },
          place: PLACE,
        }),
      );

    expect([partial, extra]).toHaveLength(2);
  });

  test('контекст экрана: params, context, read и plugs стаба', async () => {
    const stub = new ReadStub().answer(ListTasksUcDef, ok([]));
    const ctx: LoadContext<typeof TaskCardScreenDef> = stub.screenContext({
      params: { taskId: TASK_A },
      context: place,
    });

    expect(ctx).toEqual({
      params: { taskId: TASK_A },
      context: place,
      read: stub.read,
      plugs: stub.plugs,
    });
    expect(
      await new TaskCardScreenCode().load(
        stub.screenContext({ params: { taskId: TASK_A }, context: place }),
      ),
    ).toEqual(TaskErrors.NOT_FOUND.err({ taskId: TASK_A }));
  });

  test('контекст экрана: params — по схеме Def (TST-10)', () => {
    const stub = new ReadStub();
    const typed: LoadContext<typeof TaskCardScreenDef> = stub.screenContext({
      // @ts-expect-error — параметра id у карточки нет
      params: { id: TASK_A },
      context: place,
    });

    expect(typed).toBeDefined();
  });
});
