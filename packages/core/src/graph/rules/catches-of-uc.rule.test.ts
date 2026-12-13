import { describe, expect, test } from 'bun:test';
import { type AnyErrorDef, CoreErrors } from 'dmg-core';
import { DomainIds } from 'dmg-core/graph';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  GetTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import { UiScene } from '../../../testing/ui-arch';

const run = (over: Parameters<typeof UiScene.screen>[1]) =>
  new UiScene({ screens: [UiScene.screen('a', over)] }).report();

describe('UI-15: перехваченная ошибка есть среди ошибок UC экрана', () => {
  test('нарушение: ни один UC экрана не объявляет ошибку', () => {
    const error = new DomainIds(ExampleAppDef).error(TaskErrors.TOO_MANY_OPEN);

    const report = run({
      reads: [ListTasksUcDef],
      catches: [TaskErrors.TOO_MANY_OPEN],
    });

    expect(report.code).toBe(1);
    expect(report.rule('UI-15')).toEqual([
      `UI-15: экран miniUi/todo/a перехватывает ${error}, которой нет у его UC`,
    ]);
  });

  test('без нарушения: ошибка второго UC экрана — вызываемого действием', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: UiScene.call(CreateTaskUcDef) },
      catches: [TaskErrors.TOO_MANY_OPEN],
    });

    expect(report.rule('UI-15')).toEqual([]);
  });

  test('без нарушения: ошибка UC загрузки', () => {
    const report = run({
      reads: [GetTaskUcDef],
      catches: [TaskErrors.NOT_FOUND],
    });

    expect(report.rule('UI-15')).toEqual([]);
  });

  test('без нарушения: базовая ошибка ядра есть у любого UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      catches: [CoreErrors.UNAUTHORIZED],
    });

    expect(report.rule('UI-15')).toEqual([]);
  });
});

describe('UI-15: перехват действия уведомления — ошибка его UC', () => {
  test('нарушение: ошибка не из ошибок UC действия уведомления', () => {
    const n = UiScene.notification('n', {
      actions: {
        complete: {
          label: 'Выполнить',
          description: 'Выполняет задачу из уведомления.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          catches: [TaskErrors.TOO_MANY_OPEN],
          reply: 'Готово.',
        },
      },
    });

    const report = new UiScene({ screens: [], notifications: [n] }).report();

    const [line, ...rest] = report.rule('UI-15');
    expect(rest).toEqual([]);
    expect(line).toContain('miniUi/todo/n/complete');
    expect(line).toContain('example/todo/task/TASK_TOO_MANY_OPEN');
  });
});

describe('UI-15: перехват варианта вклада — у UC варианта', () => {
  const lines = (errors: readonly AnyErrorDef[]) => {
    const socket = UiScene.socket();
    return new UiScene({
      screens: [],
      sockets: [socket],
      plugs: [
        UiScene.plug(socket, {
          variants: {
            go: UiScene.press('выполнит', {
              catches: errors.map((error) => ({ error, note: 'Уже.' })),
            }),
          },
        }),
      ],
    })
      .report()
      .rule('UI-15');
  };

  test('без нарушения: код объявлен у UC варианта', () => {
    expect(lines([TaskErrors.ALREADY_DONE])).toEqual([]);
  });

  test('нарушение: код не объявлен у UC варианта', () => {
    const error = new DomainIds(ExampleAppDef).error(TaskErrors.TOO_MANY_OPEN);

    expect(lines([TaskErrors.TOO_MANY_OPEN])).toEqual([
      `UI-15: вариант miniUi/todo/probe/go перехватывает ${error}, которой нет у его UC`,
    ]);
  });

  test('без нарушения: экран места перехватывает код UC варианта вклада', () => {
    const socket = UiScene.socket();
    const screen = UiScene.screen('a', {
      reads: [],
      catches: [TaskErrors.ALREADY_DONE],
      sockets: [{ socket, at: 'parts' }],
    });
    const report = new UiScene({
      screens: [screen],
      sockets: [socket],
      plugs: [
        UiScene.plug(socket, { variants: { go: UiScene.press('выполнит') } }),
      ],
    }).report();

    expect(report.rule('UI-15')).toEqual([]);
  });
});
