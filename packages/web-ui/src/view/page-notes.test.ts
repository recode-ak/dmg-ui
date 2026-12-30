import { describe, expect, test } from 'bun:test';
import { UiAppDef } from 'dmg-ui';
import {
  ExampleUiSetDef,
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageNotes } from './page-notes';
import { PageNotePresenter } from './page-views';

// Слова уведомлений приложения: ровно одно представление на каждое, иначе
// отказ UI-06 — по строке на нарушение.

const appOf = (
  notifications: readonly (
    | typeof TaskAssignedNotificationDef
    | typeof TaskCompletedNotificationDef
  )[],
) =>
  UiAppDef.define({
    name: 'notedPages',
    label: 'Страницы с уведомлениями',
    description: 'Учебный набор для слов уведомлений.',
    set: ExampleUiSetDef,
    channel: PAGE_CHANNEL,
    stories: [],
    notifications,
    entries: {
      start: {
        label: 'Вход',
        description: 'Вход тестового приложения.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
    },
  });

const APP = appOf([TaskAssignedNotificationDef, TaskCompletedNotificationDef]);
const assigned = PageNotePresenter.for(
  TaskAssignedNotificationDef,
  ({ title }) => title,
);
const completed = PageNotePresenter.for(
  TaskCompletedNotificationDef,
  () => '  ',
);

const refusal = (make: () => unknown): string => {
  try {
    make();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
};

describe('PageNotes.of', () => {
  test('нет слов для уведомления — отказ UI-06 с именем', () => {
    expect(refusal(() => PageNotes.of(APP, [assigned]))).toBe(
      'UI-06: PageNotes приложения notedPages: нет слов для taskCompleted',
    );
  });

  test('слова вне приложения — отказ UI-06', () => {
    const app = appOf([TaskAssignedNotificationDef]);

    expect(refusal(() => PageNotes.of(app, [assigned, completed]))).toBe(
      'UI-06: PageNotes приложения notedPages: taskCompleted вне приложения',
    );
  });

  test('два представления на одно — отказ UI-06', () => {
    expect(
      refusal(() => PageNotes.of(APP, [assigned, completed, assigned])),
    ).toBe(
      'UI-06: PageNotes приложения notedPages: два представления для taskAssigned',
    );
  });

  test('все три нарушения — по порядку «нет → вне → два»', () => {
    const app = appOf([TaskAssignedNotificationDef]);

    expect(
      refusal(() => PageNotes.of(app, [completed, completed])).split('\n'),
    ).toEqual([
      'UI-06: PageNotes приложения notedPages: нет слов для taskAssigned',
      'UI-06: PageNotes приложения notedPages: taskCompleted вне приложения',
      'UI-06: PageNotes приложения notedPages: два представления для taskCompleted',
    ]);
  });

  test('два нарушения — по строке на каждое', () => {
    expect(refusal(() => PageNotes.of(APP, [assigned, assigned]))).toBe(
      [
        'UI-06: PageNotes приложения notedPages: нет слов для taskCompleted',
        'UI-06: PageNotes приложения notedPages: два представления для taskAssigned',
      ].join('\n'),
    );
  });
});

describe('PageNotes.text', () => {
  const notes = PageNotes.of(APP, [assigned, completed]);

  test('слова — по id и данным уведомления', () => {
    expect(notes.text('exampleUi/todo/taskAssigned', { title: 'Хлеб' })).toBe(
      'Хлеб',
    );
  });

  test('пустые слова и неизвестный id — undefined', () => {
    expect(
      notes.text('exampleUi/todo/taskCompleted', { title: 'Хлеб' }),
    ).toBeUndefined();
    expect(notes.text('exampleUi/todo/нетТакого', {})).toBeUndefined();
  });
});
