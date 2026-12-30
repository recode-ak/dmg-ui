import { describe, expect, it } from 'bun:test';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
} from '../../../platform/ui';
import {
  exampleTask,
  listRow,
  type TaskRow,
} from '../../../platform/ui/todo/shared/example-tasks';
import { todoViews } from './todo-lines';

const BORIS = '00000000-0000-4000-8000-000000000002';
const views = todoViews((uuid) => (uuid === BORIS ? 'Борис' : 'кто-то'));

const show = (screen: { readonly name: string }, data: object) => {
  const shown = views
    .find(`app/todo/${screen.name}`)
    ?.show(data, { selected: [] });
  if (shown === undefined) throw new Error(`нет вида ${screen.name}`);
  return shown;
};

const at = (day: number) => Date.UTC(2026, 11, day, 12);

const uuid = (n: number) => `00000000-0000-4000-9000-00000000000${n}`;

const open = (n: number, assigneeId?: string): TaskRow => ({
  ...exampleTask(uuid(n), `Дело ${n}`, 'open', { assigneeId }),
  createdAt: at(22),
});

const done: TaskRow = {
  ...exampleTask(uuid(9), 'Молоко', 'done'),
  createdAt: at(26),
  completedAt: at(27),
};

const list = (rows: readonly TaskRow[]) => ({
  tasks: rows.map(listRow),
  owned: rows,
  hasMore: false,
  hasPrev: false,
});

describe('виды экранов задач — что страница не рисует', () => {
  it('«Закрыть» — каркаса, «Назад» — браузера: их действий нет', () => {
    const assigned = { tasks: [] };

    expect(show(TaskListScreenDef, list([])).omit).toContain('close');
    expect(show(AssignedTasksScreenDef, assigned).omit).toContain('close');
    expect(show(MainMenuScreenDef, {}).omit).toContain('close');
    expect(show(TaskCardScreenDef, open(1)).omit).toContain('back');
  });

  it('переход к части по номеру и назначение исполнителя — не на странице', () => {
    expect(show(TaskListScreenDef, list([])).omit).toContain('jumpTo');
    expect(show(TaskCardScreenDef, open(1)).omit).toContain('assign');
  });
});

describe('виды экранов задач — строки под названием', () => {
  it('своя открытая ждёт с дня, порученная названа, сделанная — когда', () => {
    const rows = show(TaskListScreenDef, list([open(1), open(2, BORIS), done]))
      .items?.rows;

    expect(rows?.map((row) => row.detail)).toEqual([
      'Ждёт с 22 декабря',
      'Поручена: Борис',
      'Сделана 27 декабря',
    ]);
    expect(rows?.map((row) => row.actions)).toEqual([
      ['open', 'complete'],
      ['open', 'complete'],
      ['open'],
    ]);
    expect(rows?.map((row) => row.pick !== undefined)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('сколько сделано — по всем своим задачам, нет сделанных — ничего', () => {
    const shown = show(TaskListScreenDef, {
      ...list([open(1)]),
      owned: [open(1), done],
    });

    expect(shown.facts).toEqual([{ label: 'Сделано', text: '1' }]);
    expect(show(TaskListScreenDef, list([open(1)])).facts).toEqual([]);
  });
});

describe('виды экранов задач — карточка', () => {
  it('заголовок — задача, факты — состояние, когда добавлена и кому поручена', () => {
    const shown = show(TaskCardScreenDef, open(2, BORIS));

    expect(shown.title).toBe('Дело 2');
    expect(shown.facts).toEqual([
      { label: 'Состояние', text: 'Открыта' },
      { label: 'Добавлена', text: '22 декабря' },
      { label: 'Поручена', text: 'Борис' },
    ]);
    expect(shown.main).toBe('complete');
  });

  it('никому не поручена — строки о поручении нет', () => {
    expect(show(TaskCardScreenDef, open(1)).facts).toHaveLength(2);
  });
});

describe('виды экранов задач — поручения', () => {
  it('на пустом списке подсказки об отметке нет, с поручениями — есть', () => {
    const tasks = [listRow(open(1))];

    expect(show(AssignedTasksScreenDef, { tasks: [] }).noHint).toBe(true);
    expect(show(AssignedTasksScreenDef, { tasks }).noHint).toBeUndefined();
  });
});
