import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { TaskEvents } from 'dmg-core/testing/example';
import { OWNER, TASK_A, TASK_B, TaskCardScreenDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import type { PlugSpec } from './plug-def.types';
import { ScreenDef } from './screen-def';
import type { ScreenSpec } from './screen-def.types';

const OTHER = '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f';
const byTask = TaskCardScreenDef.refresh[0]!;
const payload = { taskId: TASK_A, ownerId: OWNER };

describe('RefreshOn.matches', () => {
  test('совпали параметр экземпляра и субъект — перечитать', () => {
    expect(byTask.matches(payload, { taskId: TASK_A }, OWNER)).toBe(true);
  });

  test('другой субъект — не перечитывать', () => {
    expect(byTask.matches(payload, { taskId: TASK_A }, OTHER)).toBe(false);
  });

  test('другой параметр экземпляра — не перечитывать', () => {
    expect(byTask.matches(payload, { taskId: TASK_B }, OWNER)).toBe(false);
  });

  test('поля нет ни в payload, ни в параметрах — не перечитывать', () => {
    expect(byTask.matches({ ownerId: OWNER }, {}, OWNER)).toBe(false);
  });

  test('any — перечитать всем', () => {
    // В примере записи `any` нет: сценарий — на локальном Def.
    const everyone = ScreenDef.define({
      name: 'everyone',
      label: 'Всем',
      description: 'Перечитывается у всех по архивации задачи.',
      reads: [],
      data: v.object({}),
      refresh: [{ event: TaskEvents.archived, any: true }],
    });

    expect(everyone.refresh[0]!.matches(payload, {}, undefined)).toBe(true);
  });

  test('запись без params, subject и any — не перечитывать', () => {
    const bare = ScreenDef.define({
      name: 'bare',
      label: 'Без условий',
      description: 'Запись перечитывания без условий.',
      reads: [],
      data: v.object({}),
      refresh: [{ event: TaskEvents.completed }],
    });

    expect(bare.refresh[0]!.matches(payload, {}, OWNER)).toBe(false);
  });
});

describe('отказ refresh: { never }', () => {
  const screen = (refresh: ScreenSpec['refresh']) =>
    UiScene.screen('snapshot', refresh === undefined ? {} : { refresh });
  const plug = (refresh: PlugSpec['refresh']) =>
    UiScene.plug(UiScene.socket(), refresh === undefined ? {} : { refresh });

  test('экран и вклад: refresh пуст — не подписывают, причина отдельным полем', () => {
    for (const def of [
      screen({ never: 'снимок' }),
      plug({ never: 'снимок' }),
    ]) {
      expect(def.refresh).toEqual([]);
      expect(def.refreshNever).toBe('снимок');
      expect(def.normalize().refreshNever).toBe('снимок');
    }
  });

  test('без отказа ключа refreshNever в normalize нет', () => {
    for (const def of [screen(undefined), plug(undefined)]) {
      expect(def.refreshNever).toBeUndefined();
      expect(def.normalize()).not.toHaveProperty('refreshNever');
    }
  });

  test('причина пустая или из пробелов — бросок с именем экрана и вклада', () => {
    for (const never of ['', '  \n ']) {
      expect(() => screen({ never })).toThrow(
        'Экран snapshot: refresh.never — причина пуста',
      );
      expect(() => plug({ never })).toThrow(
        'Вклад probe: refresh.never — причина пуста',
      );
    }
  });

  test('в графе: причина — свойство узла, рёбер refreshedBy нет', () => {
    const socket = UiScene.socket();
    const host = UiScene.screen('profile', {
      data: v.object({ sections: v.array(v.unknown()) }),
      sockets: [{ socket, at: 'sections' }],
      refresh: { never: 'не меняется' },
    });
    const scene = new UiScene({
      screens: [host],
      sockets: [socket],
      plugs: [UiScene.plug(socket, { refresh: { never: 'снимок' } })],
    });
    const graph = new AppGraph(scene.arch()).build();

    expect(graph.node('miniUi/todo/profile')?.props).toMatchObject({
      refreshNever: 'не меняется',
    });
    expect(graph.node('miniUi/todo/probe')?.props).toMatchObject({
      refreshNever: 'снимок',
    });
    expect(graph.edges().filter(({ kind }) => kind === 'refreshedBy')).toEqual(
      [],
    );
  });
});
