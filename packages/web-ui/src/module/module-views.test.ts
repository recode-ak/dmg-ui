import { describe, expect, test } from 'bun:test';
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
  test('вид — по Def экрана и по id экрана из вида', () => {
    const registry = ModuleViews.of(todo, views);

    expect(registry.screen(TaskCardScreenDef)).toBe('card');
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

  test('экран вне модуля по Def — бросок программисту', () => {
    expect(() =>
      ModuleViews.of(todo, views).screen(ProfileSummaryScreenDef),
    ).toThrow('profileSummary');
  });
});
