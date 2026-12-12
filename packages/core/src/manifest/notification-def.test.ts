import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import {
  CompleteTaskUcDef,
  GetTaskUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from 'dmg-ui/example';
import { UiScene } from '../../testing/ui-arch';

describe('NotificationDef', () => {
  test('форма: событие, получатели, чтения, данные, ссылки, действия и примеры', () => {
    expect(TaskAssignedNotificationDef.normalize()).toEqual({
      dmg: 'notification',
      name: 'taskAssigned',
      label: 'Тебе назначена задача',
      description: 'Исполнитель узнаёт о назначенной ему задаче.',
      visible: false,
      event: 'todo.task.assigned',
      recipients: { from: 'payload', fields: ['assigneeId'] },
      reads: ['listAssignedTasks'],
      data: toJsonSchema(TaskAssignedNotificationDef.data),
      links: ['assignedTasks'],
      actions: [
        {
          name: 'complete',
          label: 'Выполнить',
          description:
            'Исполнитель отмечает назначенную ему задачу выполненной.',
          uc: 'completeTask',
          input: { taskId: 'taskId' },
          catches: [TaskErrors.ALREADY_DONE.code],
          reply: 'Задача выполнена.',
        },
        {
          name: 'details',
          label: 'Открыть задачу',
          description: 'Ссылка на задачу в учебном приложении.',
          // Путь адреса — поле примера; его форму проверяет notification-link.test.ts.
          link: expect.any(String),
        },
      ],
      examples: ['sample'],
    });
  });

  test('действие без catches — перехватов нет; порядок действий — порядок ключей спеки', () => {
    const action = (label: string) => ({
      label,
      description: `${label}.`,
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово.',
    });
    const def = UiScene.notification('doneNote', {
      actions: { second: action('Второе'), first: action('Первое') },
    });

    expect(Object.keys(def.actions)).toEqual(['second', 'first']);
    const first = def.actions.first;
    expect(first && !('link' in first) ? first.catches : undefined).toEqual([]);
    expect(
      def.normalize().actions.map((a) => [a.name, !('link' in a) && a.catches]),
    ).toEqual([
      ['second', []],
      ['first', []],
    ]);
  });

  test('без actions в спеке — действий нет, normalize().actions пуст', () => {
    expect(TaskCompletedNotificationDef.actions).toEqual({});
    expect(TaskCompletedNotificationDef.normalize().actions).toEqual([]);
  });

  test('получатели из query — UC, вход и поля в форме', () => {
    expect(TaskCompletedNotificationDef.normalize().recipients).toEqual({
      from: 'query',
      uc: 'getTaskAssignee',
      input: { taskId: 'taskId' },
      fields: ['assigneeId'],
    });
  });

  test('получатели-место — UC именем, вход и имена полей места в форме', () => {
    const def = UiScene.notification('placeNote', {
      recipients: {
        from: 'place',
        uc: GetTaskUcDef,
        input: { taskId: 'taskId' },
        place: { community: 'community', topic: 'topic' },
      },
    });

    expect(def.normalize().recipients).toEqual({
      from: 'place',
      uc: 'getTask',
      input: { taskId: 'taskId' },
      place: { community: 'community', topic: 'topic' },
    });
  });
});
