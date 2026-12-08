import { describe, expect, test } from 'bun:test';
import { AppGraph, GraphQuery } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import { ExampleUiSetDef } from 'dmg-ui/example';
import { ExampleStubUiAppDef } from '../../testing/ui-app.fixture';
import { UiGraphProvider } from './ui-graph-provider';

// Запросы `who-calls` и `impact` (D-123) на учебном приложении UI: пометки
// видов `dmg-ui` дают обход «действие → экран → сторис / UI-модуль →
// приложение UI», навигация (`leadsTo`) не обходится.

const graph = new AppGraph({
  def: ExampleAppDef,
  providers: [
    new UiGraphProvider({
      set: ExampleUiSetDef,
      apps: [ExampleStubUiAppDef],
      channels: [],
    }),
  ],
}).build();
const query = new GraphQuery(graph);

const nodeOf = (id: string) => {
  const found = graph.node(id);
  if (found === undefined) throw new Error(`В графе нет узла «${id}»`);
  return found;
};
const impact = (id: string) => query.impact(nodeOf(id));
const whoCalls = (id: string) => query.whoCalls(nodeOf(id));

const depthOf = (rows: ReturnType<typeof impact>['dependents'], id: string) =>
  rows.find((row) => row.node.id === id)?.depth;
const ids = (rows: ReturnType<typeof impact>['dependents']) =>
  rows.map((row) => row.node.id);

const CREATE = 'example/todo/createTask';
const LIST = 'exampleUi/todo/taskList';
const APP = ExampleStubUiAppDef.name;

describe('GraphQuery на UI: who-calls', () => {
  test('command UC вызывают действия экрана (invokes)', () => {
    const result = whoCalls(CREATE);
    const invokes = result.groups.find(
      (group) => group.edge.kind === 'invokes',
    );

    expect(invokes?.callers.map((node) => node.id)).toEqual(
      expect.arrayContaining([`${LIST}/create`, `${LIST}/plan`]),
    );
  });
});

describe('GraphQuery на UI: impact', () => {
  test('действие → экран (подъём) → сторис (includes) и UI-модуль (подъём) → приложение UI', () => {
    const { dependents } = impact(CREATE);

    expect(depthOf(dependents, `${LIST}/create`)).toBe(1);
    expect(depthOf(dependents, LIST)).toBe(2);
    expect(
      dependents.find((row) => row.node.id === LIST)?.edge,
    ).toBeUndefined();
    expect(depthOf(dependents, 'exampleUi/todo/planTasks')).toBe(3);
    expect(
      dependents.find((row) => row.node.id === 'exampleUi/todo/planTasks')?.edge
        ?.kind,
    ).toBe('includes');
    expect(depthOf(dependents, 'exampleUi/todo')).toBe(3);
    expect(depthOf(dependents, APP)).toBe(4);
    // подъём останавливается на UI-модуле: набор UI не затронут
    expect(ids(dependents)).not.toContain('exampleUi');
  });

  test('навигация leadsTo не обходится: экран, ведущий на taskList, не зависит', () => {
    const found = ids(impact(CREATE).dependents);

    expect(found).not.toContain('exampleUi/todo/mainMenu');
    expect(found).not.toContain('exampleUi/todo/mainMenu/tasks');
    expect(found).not.toContain('exampleUi/todo/taskCard/back');
  });

  test('событие запускает уведомление (notifiedBy): уведомление — в «запускает»', () => {
    const { dependents, launches } = impact('example/todo/task/completed');

    expect(depthOf(launches, 'exampleUi/todo/taskCompleted')).toBe(1);
    expect(
      launches.find((row) => row.node.id === 'exampleUi/todo/taskCompleted')
        ?.edge?.kind,
    ).toBe('notifiedBy');
    expect(ids(dependents)).not.toContain('exampleUi/todo/taskCompleted');
  });
});
