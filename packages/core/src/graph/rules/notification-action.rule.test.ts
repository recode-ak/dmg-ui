import { describe, expect, test } from 'bun:test';
import {
  CompleteTaskUcDef,
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
} from 'dmg-core/testing/example';
import { UiScene } from '../../../testing/ui-arch';
import type {
  NotificationActionSpec,
  NotificationSpec,
} from '../../manifest/notification-def';

// UI-42: вход UC действия уведомления берётся из payload события; ключи
// `input` — поля входа UC, обязательное поле входа получает значение; у
// уведомления в место действий нет. Совпадение типов поля payload и поля
// входа правило не сверяет — это проверка при доставке.

const NODE = 'miniUi/todo/n/complete';

const complete = (
  over: Partial<NotificationActionSpec> = {},
): NotificationSpec['actions'] => ({
  complete: {
    label: 'Выполнить',
    description: 'Выполняет задачу из уведомления.',
    uc: CompleteTaskUcDef,
    input: { taskId: 'taskId' },
    reply: 'Готово.',
    ...over,
  },
});

/** Действие-ссылка: путь в данных уведомления, вход у неё не сверяется. */
const join = {
  label: 'Войти',
  description: 'Приглашение в группу.',
  link: 'invite',
} as const;

/** Строки UI-42 по уведомлению `over` поверх уведомления сцены. */
const lines = (over: Partial<NotificationSpec>) =>
  new UiScene({
    screens: [],
    notifications: [UiScene.notification('n', over)],
  })
    .report()
    .rule('UI-42');

/** Одна строка UI-42 с узлом действия. */
const single = (found: readonly string[]) => {
  const [line, ...rest] = found;
  expect(rest).toEqual([]);
  expect(line).toStartWith('UI-42: ');
  expect(line).toContain(NODE);
  return line ?? '';
};

describe('UI-42: форма действия уведомления', () => {
  test('нарушение: поля из input нет в payload события', () => {
    const line = single(
      lines({ actions: complete({ input: { taskId: 'nope' } }) }),
    );

    expect(line).toContain('nope');
  });

  test('нарушение: ключа input нет среди полей входа UC', () => {
    const line = single(
      lines({
        actions: complete({ input: { taskId: 'taskId', extra: 'ownerId' } }),
      }),
    );

    expect(line).toContain('extra');
  });

  test('нарушение: обязательное поле входа UC не получает значения', () => {
    const line = single(lines({ actions: complete({ input: {} }) }));

    expect(line).toContain('taskId');
  });

  test('нарушение: действие у уведомления в место — адресата-человека и вызывающего нет', () => {
    single(
      lines({
        recipients: {
          from: 'place',
          uc: GetTaskUcDef,
          input: { taskId: 'taskId' },
          place: { community: 'community', topic: 'topic' },
        },
        reads: [GetTaskAssigneeUcDef],
        actions: complete(),
      }),
    );
  });

  test('без нарушения: ключ input — поле входа UC, значение — поле payload; необязательное поле без значения', () => {
    expect(lines({ actions: complete() })).toEqual([]);
  });

  test('без нарушения: действие-ссылка — вход не сверяется (D-UI-168)', () => {
    expect(lines({ actions: { join } })).toEqual([]);
  });

  test('нарушение: ссылка у уведомления в место — тот же текст, что у действия', () => {
    const line = single(
      lines({
        recipients: {
          from: 'place',
          uc: GetTaskUcDef,
          input: { taskId: 'taskId' },
          place: { community: 'community', topic: 'topic' },
        },
        reads: [GetTaskAssigneeUcDef],
        actions: { complete: join },
      }),
    );

    expect(line).toContain('у уведомления в место действий нет');
  });
});
