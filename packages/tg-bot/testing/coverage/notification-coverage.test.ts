import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { UiAppDef, UiIds } from 'dmg-ui';
import { DIALOG_CHANNEL } from 'dmg-ui/chat-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from 'dmg-ui/example';
import { notificationCoverage } from './notification-coverage';

// Сверка покрытия уведомлений (D-UI-212): уведомления приложения UI бота,
// которых не доставил ни один мир, — по файлам каталога прогона.

const tmp = useTempDir('dmg-ui-coverage-');

const ids = new UiIds(ExampleUiSetDef);
const ASSIGNED = ids.notification(TaskAssignedNotificationDef);
const COMPLETED = ids.notification(TaskCompletedNotificationDef);

/** Файл мира в каталоге прогона. */
const file = (name: string, content: unknown) =>
  writeFileSync(join(tmp().path, name), JSON.stringify(content));

/** Приложение того же набора только с поручением. */
const OnlyAssigned = UiAppDef.define({
  name: 'onlyAssigned',
  label: 'Только поручение',
  description: 'Приложение с одним уведомлением набора.',
  set: ExampleUiSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  notifications: [TaskAssignedNotificationDef],
  entries: {},
});

/** Приложение того же набора: уведомления в Def не по алфавиту `id`. */
const CompletedFirst = UiAppDef.define({
  name: 'completedFirst',
  label: 'Сначала выполнение',
  description: 'Приложение с уведомлениями набора в обратном порядке.',
  set: ExampleUiSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  notifications: [TaskCompletedNotificationDef, TaskAssignedNotificationDef],
  entries: {},
});

describe('notificationCoverage', () => {
  test('две дыры — в missing и в тексте в порядке Def, не по алфавиту', () => {
    file('1.json', []);

    const coverage = notificationCoverage({
      app: CompletedFirst,
      dir: tmp().path,
    });

    expect(coverage.missing).toEqual([COMPLETED, ASSIGNED]);
    expect(coverage.text.split('\n').slice(1, 3)).toEqual([
      `- ${COMPLETED} «${TaskCompletedNotificationDef.label}»`,
      `- ${ASSIGNED} «${TaskAssignedNotificationDef.label}»`,
    ]);
  });

  test('уведомление без доставки — в missing и в тексте с подписью и подсказкой «Дописать шаг, доставляющий его»', () => {
    file('1.json', [ASSIGNED]);

    const coverage = notificationCoverage({
      app: ExampleDialogUiAppDef,
      dir: tmp().path,
    });

    expect(coverage.missing).toEqual([COMPLETED]);
    expect(coverage.text).toBe(
      [
        'Покрытие уведомлений «exampleDialog»: не доставлено ни одним тестом мира — 1 из 2:',
        `- ${COMPLETED} «${TaskCompletedNotificationDef.label}»`,
        'Дописать шаг, доставляющий его: тест на мире, после которого уведомление приходит получателю.',
      ].join('\n'),
    );
  });

  test('файлы двух миров объединяются; всё доставлено — missing пуст, текст «доставлены все 2»', () => {
    file('a.json', [COMPLETED]);
    file('b.json', [ASSIGNED]);
    file('c.json', []);

    expect(
      notificationCoverage({ app: ExampleDialogUiAppDef, dir: tmp().path }),
    ).toEqual({
      missing: [],
      text: 'Покрытие уведомлений «exampleDialog»: доставлены все 2.',
    });
  });

  test('уведомление набора вне приложения — не дыра и не в тексте; узел чужого приложения в файле не мешает', () => {
    file('1.json', ['other/m/notice']);

    const coverage = notificationCoverage({
      app: OnlyAssigned,
      dir: tmp().path,
    });

    expect(coverage.missing).toEqual([ASSIGNED]);
    expect(coverage.text).toStartWith(
      'Покрытие уведомлений «onlyAssigned»: не доставлено ни одним тестом мира — 1 из 1:',
    );
    expect(coverage.text).not.toContain(COMPLETED);
    expect(coverage.text).not.toContain('other/m/notice');
  });

  test('каталога нет — отказ: тесты шли без переменной', () => {
    const dir = join(tmp().path, 'нет');

    expect(() =>
      notificationCoverage({ app: ExampleDialogUiAppDef, dir }),
    ).toThrow(
      `notificationCoverage: каталога «${dir}» нет — тесты шли без DMG_UI_NOTIFIED_DIR?`,
    );
  });

  test('в каталоге нет записей мира (*.json) — отказ', () => {
    writeFileSync(join(tmp().path, 'заметка.txt'), 'x');
    mkdirSync(join(tmp().path, 'вложенный.json'));

    expect(() =>
      notificationCoverage({ app: ExampleDialogUiAppDef, dir: tmp().path }),
    ).toThrow(
      `notificationCoverage: в «${tmp().path}» нет записей мира — тесты шли без DMG_UI_NOTIFIED_DIR или без TelegramWorld`,
    );
  });

  test.each([
    ['не JSON', '{'],
    ['не список', '{"a":1}'],
    ['не строки', '[1]'],
  ])('файл %s — отказ с именем файла', (_, content) => {
    file('1.json', [ASSIGNED]);
    writeFileSync(join(tmp().path, '2.json'), content);

    expect(() =>
      notificationCoverage({ app: ExampleDialogUiAppDef, dir: tmp().path }),
    ).toThrow(
      `notificationCoverage: «${join(tmp().path, '2.json')}» — не список id уведомлений`,
    );
  });
});
