import { describe, expect, test } from 'bun:test';
import { CoreErrors, ok } from 'dmg-core';
import {
  ListAssignedTasksUcDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { SocketDef } from '../src/manifest/socket-def';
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
});
