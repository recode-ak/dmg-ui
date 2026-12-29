import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { taskState } from '../../../../platform/ui';
import type { TaskStateRow } from '../../../../platform/ui/todo/shared/task-state';
import { TaskListPageCode } from './task-list-page';

// Порядок и порция списка страницы. Первая открытая задача — дело главного
// экрана.

const BORIS = testUuid(2);

type Spec = Partial<TaskStateRow> & { readonly n: number };

const task = ({ n, ...over }: Spec): TaskStateRow =>
  taskState({
    uuid: testUuid(n),
    title: `Задача ${n}`,
    status: 'open',
    createdAt: n,
    ...over,
  });
const done = (n: number, completedAt: number) =>
  task({ n, status: 'done', completedAt });
const assigned = (n: number) =>
  task({ n, assignment: { assigneeId: BORIS, assignedAt: n } });

const loaded = async (rows: readonly TaskStateRow[], page = 0) => {
  const result = await new TaskListPageCode().load({
    params: { page },
    read: async () => ok([...rows]),
  } as never);
  if (!result.ok) throw new Error('не загрузилось');
  return {
    ...result.value,
    titles: result.value.tasks.map(({ title }) => title),
  };
};

describe('TaskListPageCode — порядок и порция', () => {
  test('открытые свои по добавлению, затем порученные, затем сделанные — свежие первыми', async () => {
    const { titles } = await loaded([
      done(1, 10),
      assigned(2),
      task({ n: 4 }),
      done(5, 20),
      task({ n: 3 }),
    ]);

    expect(titles).toEqual([
      'Задача 3',
      'Задача 4',
      'Задача 2',
      'Задача 5',
      'Задача 1',
    ]);
  });

  test('одни порученные — дело первая из них', async () => {
    const { titles } = await loaded([assigned(7), assigned(6)]);

    expect(titles).toEqual(['Задача 6', 'Задача 7']);
  });

  test('порция — десять строк: открытые на первой, остальное листается', async () => {
    const rows = [
      ...Array.from({ length: 11 }, (_, i) => done(i + 1, i + 1)),
      task({ n: 20 }),
    ];

    const first = await loaded(rows);
    const second = await loaded(rows, 1);

    expect(first.tasks).toHaveLength(10);
    expect(first.titles[0]).toBe('Задача 20');
    expect(first).toMatchObject({ hasMore: true, hasPrev: false });
    expect(second.titles).toEqual(['Задача 2', 'Задача 1']);
    expect(second).toMatchObject({ hasMore: false, hasPrev: true });
    expect(second.owned).toHaveLength(12);
  });

  test('поле новой задачи пустое; у «Запланировать» начальные значения прежние', () => {
    const code = new TaskListPageCode();

    expect(code.defaults('create')).toEqual({});
    expect(code.defaults('plan')).toEqual({
      priority: 'normal',
      remindMe: false,
    });
  });
});
