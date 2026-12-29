import { describe, expect, it } from 'bun:test';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
} from '../../../platform/ui';
import { todoViews } from './todo-lines';

const omitted = (screen: { readonly name: string }, data: object) =>
  todoViews.find(`app/todo/${screen.name}`)?.show(data, { selected: [] }).omit;

describe('виды экранов задач — что страница не рисует', () => {
  it('«Закрыть» — каркаса, «Назад» — браузера: их действий нет', () => {
    const list = { tasks: [] };

    expect(omitted(TaskListScreenDef, list)).toContain('close');
    expect(omitted(AssignedTasksScreenDef, list)).toContain('close');
    expect(omitted(MainMenuScreenDef, {})).toContain('close');
    expect(omitted(TaskCardScreenDef, { title: '', status: 'open' })).toContain(
      'back',
    );
  });
});
