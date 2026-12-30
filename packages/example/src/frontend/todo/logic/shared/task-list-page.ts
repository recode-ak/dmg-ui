import { type DomainError, ok, type Result } from 'dmg-core';
import { ListTasksUcDef, TaskAr } from 'dmg-core/testing/example';
import type { DataOf, FieldValues, LoadContext } from 'dmg-ui';
import type { TaskListScreenDef } from '../../../../platform/ui';
import {
  listRow,
  type TaskRow,
  TaskRows,
} from '../../../../platform/ui/todo/shared/example-tasks';
import { TaskListScreenCode } from './task-list.scode';

type List = typeof TaskListScreenDef;

/**
 * Строк за раз — сколько берёт одна команда выполнения набора: открытых не
 * больше трёх, они все на первой.
 */
const BATCH = 10;

/**
 * Открытые свои по добавлению (первая — дело главного экрана), затем
 * порученные, затем сделанные — свежие первыми.
 */
const ordered = (rows: readonly TaskRow[]): readonly TaskRow[] => {
  const open = rows
    .filter((row) => TaskAr.readonly(row).isOpen())
    .toSorted((a, b) => a.createdAt - b.createdAt);
  return [
    ...open.filter((row) => row.assignment === undefined),
    ...open.filter((row) => row.assignment !== undefined),
    ...rows
      .filter((row) => !TaskAr.readonly(row).isOpen())
      .toSorted((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
  ];
};

/**
 * Список задач для страницы: тот же экран и те же действия, что у бота, свои —
 * порядок, порция и пустое поле новой задачи. Файл без `.scode`: это не код
 * своего экрана, а вариант кода списка (NM-01 даёт суффикс паре с Def).
 */
export class TaskListPageCode extends TaskListScreenCode {
  override async load({
    params,
    read,
  }: LoadContext<List>): Promise<Result<DataOf<List>, DomainError>> {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    const owned = new TaskRows(listed.value).all;
    const from = params.page * BATCH;
    return ok({
      tasks: ordered(owned)
        .slice(from, from + BATCH)
        .map(listRow),
      owned: [...owned],
      hasMore: owned.length > from + BATCH,
      hasPrev: params.page > 0,
    });
  }

  override defaults(name: string): FieldValues {
    return name === 'create' ? {} : super.defaults(name);
  }
}
