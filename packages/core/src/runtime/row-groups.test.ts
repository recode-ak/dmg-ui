import { describe, expect, test } from 'bun:test';
import { testRenderContext } from '../../testing/ui-runtime.fixture';
import type { RowSpec } from '../manifest/screen-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { ActionView, InstanceView } from './outcome.types';
import { rowGroups } from './row-groups';

// Группы действий строки по списку: одна точка пары для всех каналов. Вид —
// литерал `InstanceView`, действия набора — только `row` из Def.

const AVAILABLE = { kind: 'available' } as const;
const DISABLED = { kind: 'disabled', text: 'Нельзя' } as const;

const TASKS: RowSpec = { list: 'tasks', key: 'uuid', label: 'title' };
const NOTES: RowSpec = { list: 'notes', key: 'uuid', label: 'title' };

const BREAD = { value: 'b1', label: 'Хлеб' };
const MILK = { value: 'm2', label: 'Молоко' };

/** Действие вида с `rows`; без `rows` — обычное действие. */
const action = (
  name: string,
  rows?: ActionView['rows'],
  availability: ActionView['availability'] = AVAILABLE,
): ActionView => ({
  name,
  availability,
  fields: [],
  ...(rows === undefined ? {} : { rows }),
});

const viewOf = (actions: readonly ActionView[]): InstanceView => ({
  screen: 'app/m/list',
  address: { screen: 'app/m/list', params: {} },
  revision: 1,
  status: 'ready',
  data: {},
  context: testRenderContext,
  actions,
  locals: [],
});

describe('rowGroups — группы действий строки по списку', () => {
  test('действий строки нет — групп нет', () => {
    const view = viewOf([action('save')]);

    expect(rowGroups(view, { save: {} })).toEqual([]);
  });

  test('одно действие строки — группа из одного действия, ячейка на строку', () => {
    const view = viewOf([action('save'), action('open', [BREAD, MILK])]);

    expect(rowGroups(view, { save: {}, open: { row: TASKS } })).toEqual([
      {
        list: 'tasks',
        actions: ['open'],
        rows: [[{ action: 'open', ...BREAD }], [{ action: 'open', ...MILK }]],
        allRows: [
          [{ action: 'open', ...BREAD }],
          [{ action: 'open', ...MILK }],
        ],
      },
    ]);
  });

  test('два действия одного списка — строки по месту, ячейки в порядке вида, у каждой свои ключ, подпись, отметка и строка', () => {
    const done = [
      { value: 1, label: '✅ Выполнить', chosen: false },
      { value: 2, label: '✅ Выполнить', chosen: true, line: 'Молоко' },
    ];
    const view = viewOf([
      action('open', [BREAD, MILK]),
      action('save'),
      action('done', done),
    ]);
    const paired = [
      [
        { action: 'open', ...BREAD },
        { action: 'done', value: 1, label: '✅ Выполнить', chosen: false },
      ],
      [
        { action: 'open', ...MILK },
        {
          action: 'done',
          value: 2,
          label: '✅ Выполнить',
          chosen: true,
          line: 'Молоко',
        },
      ],
    ];

    expect(
      rowGroups(view, {
        open: { row: TASKS },
        save: {},
        done: { row: { list: 'tasks', key: 'code', label: 'doneLabel' } },
      }),
    ).toEqual([
      {
        list: 'tasks',
        actions: ['open', 'done'],
        rows: paired,
        allRows: paired,
      },
    ]);
  });

  test('разные списки — разные группы в порядке первого действия в виде', () => {
    const view = viewOf([
      action('peek', [MILK]),
      action('open', [BREAD]),
      action('hide', [MILK]),
    ]);

    const groups = rowGroups(view, {
      peek: { row: NOTES },
      open: { row: TASKS },
      hide: { row: NOTES },
    });

    expect(groups.map(({ list, actions }) => ({ list, actions }))).toEqual([
      { list: 'notes', actions: ['peek', 'hide'] },
      { list: 'tasks', actions: ['open'] },
    ]);
  });

  test('скрытого действия в виде нет — группа из оставшихся', () => {
    const view = viewOf([action('done', [BREAD])]);

    expect(
      rowGroups(view, { open: { row: TASKS }, done: { row: TASKS } }),
    ).toEqual([
      {
        list: 'tasks',
        actions: ['done'],
        rows: [[{ action: 'done', ...BREAD }]],
        allRows: [[{ action: 'done', ...BREAD }]],
      },
    ]);
  });

  test('отключённое действие — в группе и в allRows, но не в строках', () => {
    const view = viewOf([
      action('open', [BREAD], DISABLED),
      action('done', [BREAD]),
    ]);

    expect(
      rowGroups(view, { open: { row: TASKS }, done: { row: TASKS } }),
    ).toEqual([
      {
        list: 'tasks',
        actions: ['open', 'done'],
        rows: [[{ action: 'done', ...BREAD }]],
        allRows: [
          [
            { action: 'open', ...BREAD },
            { action: 'done', ...BREAD },
          ],
        ],
      },
    ]);
  });

  test('все действия списка отключены — строк нет, в allRows строки есть', () => {
    const view = viewOf([action('open', [BREAD], DISABLED)]);

    expect(rowGroups(view, { open: { row: TASKS } })).toEqual([
      {
        list: 'tasks',
        actions: ['open'],
        rows: [],
        allRows: [[{ action: 'open', ...BREAD }]],
      },
    ]);
  });

  test('список пуст — группа без строк', () => {
    const view = viewOf([action('open', []), action('done', [])]);

    expect(
      rowGroups(view, { open: { row: TASKS }, done: { row: TASKS } }),
    ).toEqual([
      { list: 'tasks', actions: ['open', 'done'], rows: [], allRows: [] },
    ]);
  });

  test('у действий одного списка разное число строк — CodeDefect с экраном и списком, без значений', () => {
    const view = viewOf([
      action('open', [BREAD, MILK]),
      action('done', [BREAD], DISABLED),
    ]);
    const run = () =>
      rowGroups(view, { open: { row: TASKS }, done: { row: TASKS } });

    expect(run).toThrow(CodeDefect);
    expect(run).toThrow('app/m/list');
    expect(run).toThrow('tasks');
    expect(run).not.toThrow('Хлеб');
  });
});
