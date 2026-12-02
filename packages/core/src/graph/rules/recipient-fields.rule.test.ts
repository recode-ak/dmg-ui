import { describe, expect, test } from 'bun:test';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  ListTasksUcDef,
  RemoveUserUcDef,
} from 'dmg-core/testing/example';
import { UiScene } from '../../../testing/ui-arch';
import type { RecipientsSpec } from '../../manifest/notification-def';

const report = (recipients: RecipientsSpec) => {
  const n = UiScene.notification('n', { recipients });
  return new UiScene({ screens: [], notifications: [n] }).report();
};

const run = (fields: string[]) => report({ from: 'payload', fields });

/** Строки UI-18 при получателях из выхода `uc` с входом `input`. */
const query = (
  uc: Extract<RecipientsSpec, { from: 'query' }>['uc'],
  input: Readonly<Record<string, string>>,
) => report({ from: 'query', uc, input, fields: ['ownerId'] }).rule('UI-18');

const HEAD = 'UI-18: уведомление miniUi/todo/n: ';

describe('UI-18: получатели уведомления — поля payload события', () => {
  test('нарушение: поля нет в payload события', () => {
    const report = run(['nope']);

    expect(report.code).toBe(1);
    expect(report.rule('UI-18')).toEqual([
      'UI-18: уведомление miniUi/todo/n: поля nope нет в payload события example/todo/task/assigned',
    ]);
  });

  test('нарушение: список получателей пуст', () => {
    const [line, ...rest] = run([]).rule('UI-18');

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-18: уведомление miniUi/todo/n: ');
    expect(line).toContain('пуст');
  });

  test('без нарушения: несколько полей, все в payload', () => {
    expect(run(['assigneeId', 'ownerId']).rule('UI-18')).toEqual([]);
  });
});

describe('UI-18: получатели из выхода query UC (from: query)', () => {
  test('без нарушения: query UC с system в callers, вход — из полей payload', () => {
    expect(query(GetTaskUcDef, { taskId: 'taskId' })).toEqual([]);
  });

  test('нарушение: список получателей пуст', () => {
    const [line, ...rest] = report({
      from: 'query',
      uc: GetTaskUcDef,
      input: { taskId: 'taskId' },
      fields: [],
    }).rule('UI-18');

    expect(rest).toEqual([]);
    expect(line).toBe(`${HEAD}список получателей пуст`);
  });

  test('нарушение: UC получателей — не query', () => {
    const [line, ...rest] = query(RemoveUserUcDef, { userId: 'assigneeId' });

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('removeUser');
  });

  test('нарушение: в callers UC нет system', () => {
    const [line, ...rest] = query(ListTasksUcDef, {});

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('listTasks');
  });

  test('нарушение: значение входа — не поле payload события', () => {
    const [line, ...rest] = query(GetTaskUcDef, { taskId: 'nope' });

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('nope');
  });
});

/** Экран сцены: у модуля без сторис нет раздела, и UI-37 шумел бы в каждой проверке. */
const TARGET = UiScene.screen('target');

/** Отчёт при получателях-месте из выхода `uc` с входом `input`; чтение данных — системное, UI-41 молчит. */
const placeReport = (
  uc: Extract<RecipientsSpec, { from: 'place' }>['uc'],
  input: Readonly<Record<string, string>>,
) => {
  const n = UiScene.notification('n', {
    recipients: {
      from: 'place',
      uc,
      input,
      place: { community: 'community', topic: 'topic' },
    },
    reads: [GetTaskAssigneeUcDef],
  });
  return new UiScene({
    screens: [TARGET],
    stories: [UiScene.story('s', [TARGET])],
    notifications: [n],
  }).report();
};

const place = (
  uc: Extract<RecipientsSpec, { from: 'place' }>['uc'],
  input: Readonly<Record<string, string>>,
) => placeReport(uc, input).rule('UI-18');

describe('UI-18: получатели-место (from: place)', () => {
  test('без нарушения: query UC с system в callers, вход — из полей payload; списка полей нет — «список пуст» не срабатывает; других нарушений граф не даёт', () => {
    const report = placeReport(GetTaskUcDef, { taskId: 'taskId' });

    expect(report.rule('UI-18')).toEqual([]);
    // Шум сцены без экранов — UI-11 (visible UC не вызваны); остальное чисто.
    expect(
      report.lines.filter(
        (line) => /^[A-Z]+-\d+: /.test(line) && !line.startsWith('UI-11: '),
      ),
    ).toEqual([]);
  });

  test('нарушение: UC мест — не query', () => {
    const [line, ...rest] = place(RemoveUserUcDef, { userId: 'assigneeId' });

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('removeUser');
  });

  test('нарушение: в callers UC мест нет system', () => {
    const [line, ...rest] = place(ListTasksUcDef, {});

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('listTasks');
  });

  test('нарушение: значение входа — не поле payload события', () => {
    const [line, ...rest] = place(GetTaskUcDef, { taskId: 'nope' });

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('nope');
  });
});
