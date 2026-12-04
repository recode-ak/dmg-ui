import { describe, expect, test } from 'bun:test';
import { CreateTaskUcDef, ListTasksUcDef } from 'dmg-core/testing/example';
import { UiScene } from '../../../testing/ui-arch';

const lines = (uc: typeof CreateTaskUcDef | typeof ListTasksUcDef) => {
  const screen = UiScene.screen('a', { actions: { list: UiScene.call(uc) } });
  return new UiScene({ screens: [screen] }).report();
};

describe('UI-09: действие вызывает только command UC', () => {
  test('нарушение: действие вызывает query UC', () => {
    const report = lines(ListTasksUcDef);

    expect(report.code).toBe(1);
    expect(report.rule('UI-09')).toEqual([
      'UI-09: действие miniUi/todo/a/list вызывает query UC example/todo/listTasks: чтение — в загрузке экрана',
    ]);
  });

  test('без нарушения: действие вызывает command UC', () => {
    expect(lines(CreateTaskUcDef).rule('UI-09')).toEqual([]);
  });
});

describe('UI-09: действие уведомления вызывает только command UC', () => {
  test('нарушение: действие уведомления вызывает query UC', () => {
    const n = UiScene.notification('n', {
      actions: {
        list: {
          label: 'Список',
          description: 'Читает список из уведомления.',
          uc: ListTasksUcDef,
          input: {},
          reply: 'Готово.',
        },
      },
    });

    const report = new UiScene({ screens: [], notifications: [n] }).report();

    expect(report.code).toBe(1);
    const [line, ...rest] = report.rule('UI-09');
    expect(rest).toEqual([]);
    expect(line).toContain('miniUi/todo/n/list');
    expect(line).toContain('example/todo/listTasks');
  });
});
