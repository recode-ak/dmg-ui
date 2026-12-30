import { describe, expect, test } from 'bun:test';
import {
  AggregateDef,
  AppDef,
  allowAll,
  EventDef,
  EventReactionDef,
  ModuleDef,
  UseCaseDef,
} from 'dmg-core';
import { GetAnswerUcDef } from 'dmg-core/agent';
import {
  GetUserUcDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { AgentExampleAppDef } from 'dmg-core/testing/example-agent';
import { type AnyUiAppDef, UiAppDef } from 'dmg-ui';
import { ArchReport, UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { PageGraphProvider } from './page-graph-provider';

// PG-09: экран приложения страничного канала и вклад в его месте читают
// данные агрегата, у которого есть события, — называют `refresh` или прямо
// отказываются (`refresh: { never: 'почему' }`). Страница живёт долго, и без
// этого человек молча смотрит на старое.

type SceneParts = ConstructorParameters<typeof UiScene>[0];

const HEAD = 'PG-09: ';
const TASK_EVENTS = 'archived, assigned, completed, created, unassigned';

const taskList = (over: Parameters<typeof UiScene.screen>[1] = {}) =>
  UiScene.screen('taskList', over);

/** Отчёт: приложения `apps` сцены — страничные, маршрутов нет. */
const reportOf = (
  scene: UiScene,
  apps: readonly AnyUiAppDef[] = [scene.app],
  setApps: readonly AnyUiAppDef[] = apps,
) => {
  const report = ArchReport.of(
    UiScene.appOf(scene.set, setApps, [
      new PageGraphProvider({ apps: apps.map((app) => ({ app, routes: [] })) }),
    ]),
  );
  // Граф собран: иначе правила не проверялись бы и «молчит» ничего не значит.
  expect(report.rule('ARC-13')).toEqual([]);
  return report;
};

const lines = (parts: SceneParts) => reportOf(new UiScene(parts)).rule('PG-09');

const screens = (...list: SceneParts['screens']): SceneParts => ({
  screens: list,
  stories: list.map((screen) => UiScene.story(`${screen.name}Story`, [screen])),
});

const appWith = (
  scene: UiScene,
  name: string,
  over: Partial<Pick<AnyUiAppDef, 'channel' | 'stories' | 'entries'>>,
) =>
  UiAppDef.define({
    name,
    label: `Приложение ${name}`,
    description: 'Второе приложение той же сцены.',
    set: scene.set,
    channel: 'mini-channel',
    stories: scene.app.stories,
    entries: scene.app.entries,
    ...over,
  });

describe('PG-09: экран называет refresh или отказывается', () => {
  test('экран без refresh — строка с экраном, query, агрегатом и событиями', () => {
    expect(lines(screens(taskList()))).toEqual([
      `${HEAD}экран miniUi/todo/taskList читает listTasks, а task меняют события ${TASK_EVENTS}: назови refresh или refresh: { never: 'почему' }`,
    ]);
  });

  test('пустой список refresh — не отказ: то же нарушение', () => {
    expect(lines(screens(taskList({ refresh: [] })))).toHaveLength(1);
  });

  test('есть запись refresh — чисто, какое событие нужно, правило не судит', () => {
    const screen = taskList({
      refresh: [{ event: TaskEvents.archived, any: true }],
    });

    expect(lines(screens(screen))).toEqual([]);
  });

  test('отказ never с причиной — чисто', () => {
    const screen = taskList({ refresh: { never: 'снимок на момент входа' } });

    expect(lines(screens(screen))).toEqual([]);
  });

  test('две query изменяемых агрегатов — по строке на каждую', () => {
    const screen = taskList({ reads: [ListTasksUcDef, GetUserUcDef] });

    expect(lines(screens(screen))).toEqual([
      expect.stringContaining('читает listTasks, а task меняют события'),
      expect.stringContaining('читает getUser, а user меняют события removed:'),
    ]);
  });

  test('экран без чтений — чисто', () => {
    expect(lines(screens(taskList({ reads: [] })))).toEqual([]);
  });

  test('экран, попавший в приложение только через entry, проверяется', () => {
    const scene = new UiScene({ screens: [taskList()], appStories: [] });

    expect(reportOf(scene).rule('PG-09')).toHaveLength(1);
  });

  test('экран двух web-приложений — одно нарушение', () => {
    const scene = new UiScene(screens(taskList()));
    const second = appWith(scene, 'secondWeb', {});

    expect(reportOf(scene, [scene.app, second]).rule('PG-09')).toHaveLength(1);
  });

  test('экран только другого канала (у бота) — чисто', () => {
    const scene = new UiScene(screens(taskList()));
    const web = appWith(scene, 'emptyWeb', { stories: [], entries: {} });

    expect(reportOf(scene, [web], [scene.app, web]).rule('PG-09')).toEqual([]);
  });
});

describe('PG-09: вклад отвечает за свои чтения сам', () => {
  const socket = UiScene.socket();
  const host = UiScene.screen('profile', {
    reads: [],
    data: v.object({ sections: v.array(v.unknown()) }),
    sockets: [{ socket, at: 'sections' }],
  });
  const withPlug = (over: Parameters<typeof UiScene.plug>[1] = {}) =>
    lines({
      ...screens(host),
      sockets: [socket],
      consumer: { plugs: [UiScene.plug(socket, over)] },
    });

  test('вклад без refresh — нарушение на вкладе, не на хозяине', () => {
    expect(withPlug()).toEqual([
      `${HEAD}вклад miniUi/users/probe читает listTasks, а task меняют события ${TASK_EVENTS}: назови refresh или refresh: { never: 'почему' }`,
    ]);
  });

  test('вклад с refresh и вклад с never — чисто', () => {
    expect(
      withPlug({ refresh: [{ event: TaskEvents.created, any: true }] }),
    ).toEqual([]);
    expect(withPlug({ refresh: { never: 'снимок' } })).toEqual([]);
  });

  test('refresh хозяина за вклад не отвечает', () => {
    const own = UiScene.screen('profile', {
      data: v.object({ sections: v.array(v.unknown()) }),
      sockets: [{ socket, at: 'sections' }],
      refresh: [{ event: TaskEvents.created, any: true }],
    });

    expect(
      lines({
        ...screens(own),
        sockets: [socket],
        consumer: { plugs: [UiScene.plug(socket)] },
      }),
    ).toEqual([expect.stringContaining('вклад miniUi/users/probe')]);
  });

  test('вклад в месте экрана не из web-приложения — чисто', () => {
    expect(
      lines({
        screens: [host],
        sockets: [socket],
        entries: {},
        consumer: { plugs: [UiScene.plug(socket)] },
      }),
    ).toEqual([]);
  });
});

// Свой домен: агрегат, событие которого публикует только реакция.
const NoteEvents = EventDef.define('notes.note', {
  swept: {
    label: 'Убрана',
    description: 'Заметка убрана.',
    payload: v.object({}),
  },
});
const NoteArDef = AggregateDef.define({
  name: 'note',
  label: 'Заметка',
  description: 'Заметка.',
  state: v.object({
    uuid: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    version: v.number(),
  }),
  events: NoteEvents,
  errors: {},
});
const GetNoteUcDef = UseCaseDef.define({
  name: 'getNote',
  label: 'Заметка',
  description: 'Читает заметку.',
  type: 'query',
  aggregate: NoteArDef,
  callers: ['user'],
  policy: allowAll,
  input: v.object({}),
  output: v.object({}),
  errors: [],
});
const SweepNotesErDef = EventReactionDef.define({
  name: 'sweepNotes',
  label: 'Убрать заметки',
  description: 'Убирает заметки по завершении задачи.',
  on: [TaskEvents.completed],
  touches: [NoteArDef],
  emits: [NoteEvents.swept],
});
const NotesAppDef = AppDef.define({
  name: 'notes',
  label: 'Заметки',
  description: 'Приложение с реакцией, меняющей заметки.',
  modules: [
    ...AgentExampleAppDef.modules,
    ModuleDef.define({
      name: 'notes',
      label: 'Заметки',
      description: 'Модуль заметок.',
      dependsOn: [],
      aggregates: [NoteArDef],
      useCases: [GetNoteUcDef],
      reactions: [SweepNotesErDef],
      jobs: [],
    }),
  ],
});

describe('PG-09: что делает агрегат изменяемым', () => {
  test('emits реакции — нарушение', () => {
    const screen = taskList({ reads: [GetNoteUcDef] });

    expect(lines({ ...screens(screen), app: NotesAppDef })).toEqual([
      expect.stringContaining('читает getNote, а note меняют события swept:'),
    ]);
  });

  test('у агрегата нет событий, хотя у других есть, — чисто', () => {
    const screen = taskList({ reads: [GetAnswerUcDef] });

    expect(lines({ ...screens(screen), app: AgentExampleAppDef })).toEqual([]);
  });
});
