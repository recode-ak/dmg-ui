import { describe, expect, test } from 'bun:test';
import {
  GetTaskUcDef,
  ListTasksUcDef,
  RemoveUserUcDef,
} from 'dmg-core/testing/example';
import { UiScene } from '../../../testing/ui-arch';

describe('UI-12: экран вызывает только UC для человека (visible)', () => {
  test('нарушение: экран читает UC с visible: false', () => {
    const screen = UiScene.screen('a', { reads: [GetTaskUcDef] });

    const report = new UiScene({ screens: [screen] }).report();

    expect(report.code).toBe(1);
    expect(report.rule('UI-12')).toEqual([
      'UI-12: miniUi/todo/a вызывает UC example/todo/getTask, не предназначенный человеку (visible: false)',
    ]);
  });

  test('нарушение: уведомление читает UC с visible: false', () => {
    const n = UiScene.notification('n', { reads: [GetTaskUcDef] });

    const report = new UiScene({ screens: [], notifications: [n] }).report();

    expect(report.rule('UI-12')).toEqual([
      'UI-12: miniUi/todo/n вызывает UC example/todo/getTask, не предназначенный человеку (visible: false)',
    ]);
  });

  test('без нарушения: экран читает UC с visible: true', () => {
    const screen = UiScene.screen('a', { reads: [ListTasksUcDef] });

    const report = new UiScene({ screens: [screen] }).report();

    expect(report.rule('UI-12')).toEqual([]);
  });
});

/** Сцена с экраном и сторис: без них UI-37 шумит в каждой проверке. */
const placeScene = (reads: readonly (typeof GetTaskUcDef)[]) => {
  const target = UiScene.screen('target');
  const n = UiScene.notification('n', {
    recipients: {
      from: 'place',
      uc: GetTaskUcDef,
      input: { taskId: 'taskId' },
      place: { community: 'community', topic: 'topic' },
    },
    reads: [...reads],
  });
  return new UiScene({
    screens: [target],
    stories: [UiScene.story('s', [target])],
    notifications: [n],
  }).report();
};

describe('UI-12: уведомление в место', () => {
  test('место со служебным UC в reads — UI-12 молчит: данные читает система, а не человек', () => {
    expect(placeScene([GetTaskUcDef]).rule('UI-12')).toEqual([]);
  });

  test('уведомление человеку с тем же UC — строка', () => {
    const n = UiScene.notification('n', { reads: [GetTaskUcDef] });

    const report = new UiScene({ screens: [], notifications: [n] }).report();

    expect(report.rule('UI-12')).toHaveLength(1);
  });
});

describe('UI-12: действие уведомления вызывает только UC для человека', () => {
  test('нарушение: действие уведомления вызывает UC с visible: false', () => {
    const n = UiScene.notification('n', {
      actions: {
        remove: {
          label: 'Удалить',
          description: 'Удаляет пользователя из уведомления.',
          uc: RemoveUserUcDef,
          input: { userId: 'assigneeId' },
          reply: 'Удалён.',
        },
      },
    });

    const report = new UiScene({ screens: [], notifications: [n] }).report();

    const [line, ...rest] = report.rule('UI-12');
    expect(rest).toEqual([]);
    expect(line).toContain('miniUi/todo/n/remove');
    expect(line).toContain('example/users/removeUser');
    expect(line).toContain('visible: false');
  });
});

describe('UI-12: вклад и его варианты вызывают только UC для человека', () => {
  test('нарушение: вклад читает UC с visible: false', () => {
    const socket = UiScene.socket();
    const report = new UiScene({
      screens: [],
      sockets: [socket],
      plugs: [UiScene.plug(socket, { reads: [GetTaskUcDef] })],
    }).report();

    expect(report.rule('UI-12')).toEqual([
      'UI-12: miniUi/todo/probe вызывает UC example/todo/getTask, не предназначенный человеку (visible: false)',
    ]);
  });

  test('без нарушения: вклад читает UC для человека', () => {
    const socket = UiScene.socket();
    const report = new UiScene({
      screens: [],
      sockets: [socket],
      plugs: [UiScene.plug(socket, { reads: [ListTasksUcDef] })],
    }).report();

    expect(report.rule('UI-12')).toEqual([]);
  });
});

describe('UI-12: вариант вклада вызывает только UC для человека', () => {
  test('нарушение: UC варианта с visible: false', () => {
    const socket = UiScene.socket();
    const report = new UiScene({
      screens: [],
      sockets: [socket],
      plugs: [
        UiScene.plug(socket, {
          variants: { go: UiScene.press('удалит', { uc: RemoveUserUcDef }) },
        }),
      ],
    }).report();

    expect(report.rule('UI-12')).toEqual([
      'UI-12: miniUi/todo/probe/go вызывает UC example/users/removeUser, не предназначенный человеку (visible: false)',
    ]);
  });
});
