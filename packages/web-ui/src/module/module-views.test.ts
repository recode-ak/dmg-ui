import { describe, expect, test } from 'bun:test';
import { UiAppDef, UiModuleDef } from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  MainMenuScreenDef,
  ProfileSummaryScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { ModuleView, ModuleViews } from './module-views';

const todo = ExampleUiSetDef.modules.find((module) => module.name === 'todo');
if (todo === undefined) throw new Error('нет модуля todo');

const views = [
  ModuleView.for(TaskListScreenDef, 'list'),
  ModuleView.for(TaskCardScreenDef, 'card'),
  ModuleView.for(AssignedTasksScreenDef, 'assigned'),
  ModuleView.for(MainMenuScreenDef, 'menu'),
];

describe('ModuleViews', () => {
  test('вид — по id экрана из вида области', () => {
    const registry = ModuleViews.of(todo, views);

    expect(registry.find('exampleUi/todo/taskCard')).toBe('card');
    expect(registry.find('exampleUi/todo/taskList')).toBe('list');
    expect(registry.find('exampleUi/profile/taskList')).toBeUndefined();
    expect(registry.find('exampleUi/todo/nope')).toBeUndefined();
  });

  test('нет вида, вид вне модуля, два на экран — отказ UI-06', () => {
    expect(() => ModuleViews.of(todo, views.slice(1))).toThrow(
      'UI-06: ModuleViews модуля todo: нет вида для taskList',
    );
    expect(() =>
      ModuleViews.of(todo, [
        ...views,
        ModuleView.for(ProfileSummaryScreenDef, 'me'),
      ]),
    ).toThrow('profileSummary вне модуля');
    expect(() =>
      ModuleViews.of(todo, [
        ...views,
        ModuleView.for(TaskListScreenDef, 'again'),
      ]),
    ).toThrow('два для taskList');
  });
});

describe('ModuleViews с приложением (D-UI-284)', () => {
  /** Приложение, взявшее из модуля один экран — `taskList`. */
  const partial = UiAppDef.define({
    name: 'partialPages',
    label: 'Часть модуля',
    description: 'Приложение с одним экраном модуля.',
    set: ExampleUiSetDef,
    channel: 'dmg-ui-pages',
    stories: [],
    entries: {
      start: {
        label: 'Вход',
        description: 'Вход тестового приложения.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
    },
  });
  const list = ModuleView.for(TaskListScreenDef, 'list');
  const card = ModuleView.for(TaskCardScreenDef, 'card');

  test('хватает видов своих экранов; чужой экран без вида — undefined', () => {
    const registry = ModuleViews.of(todo, [list], partial);

    expect(registry.find('exampleUi/todo/taskList')).toBe('list');
    expect(registry.find('exampleUi/todo/taskCard')).toBeUndefined();
  });

  test('вид чужого экрана того же модуля разрешён', () => {
    const registry = ModuleViews.of(todo, [list, card], partial);

    expect(registry.find('exampleUi/todo/taskCard')).toBe('card');
  });

  test('нет вида своего экрана, вид вне модуля, два на экран — отказ UI-06', () => {
    expect(() => ModuleViews.of(todo, [card], partial)).toThrow(
      'UI-06: ModuleViews модуля todo: нет вида для taskList',
    );
    expect(() =>
      ModuleViews.of(
        todo,
        [list, ModuleView.for(ProfileSummaryScreenDef, 'me')],
        partial,
      ),
    ).toThrow('profileSummary вне модуля');
    expect(() => ModuleViews.of(todo, [list, list], partial)).toThrow(
      'два для taskList',
    );
  });

  test('у приложения нет ни одного экрана модуля — бросок', () => {
    const profile = ExampleUiSetDef.modules.find((m) => m.name === 'profile');
    if (profile === undefined) throw new Error('нет модуля profile');
    const me = ModuleView.for(ProfileSummaryScreenDef, 'me');

    expect(() => ModuleViews.of(profile, [me], partial)).toThrow(
      'ModuleViews: у приложения partialPages нет ни одного экрана модуля profile',
    );
  });

  test('модуль не из набора приложения — бросок', () => {
    const stray = UiModuleDef.define({
      name: 'stray',
      label: 'Чужой',
      description: 'Модуль вне набора.',
      screens: [],
      stories: [],
    });

    expect(() => ModuleViews.of(stray, [], partial)).toThrow(
      'ModuleViews: модуля stray нет в наборе приложения partialPages',
    );
  });
});
