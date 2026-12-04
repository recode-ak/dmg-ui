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
      ],
      examples: ['sample'],
    });
  });

  test('действие: Def хранит имя, UC, вход, перехваты и ответ; normalize — UC и ошибки именами', () => {
    const def = UiScene.notification('doneNote', {
      actions: {
        finish: {
          label: 'Завершить',
          description: 'Завершает задачу из уведомления.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          catches: [TaskErrors.ALREADY_DONE, TaskErrors.ARCHIVED],
          reply: 'Готово.',
        },
        quick: {
          label: 'Быстро',
          description: 'Действие без перехватов.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          reply: 'Сделано.',
        },
      },
    });

    const finish = def.actions.finish;
    expect(Object.keys(def.actions)).toEqual(['finish', 'quick']);
    expect(finish?.name).toBe('finish');
    expect(finish?.uc).toBe(CompleteTaskUcDef);
    expect(finish?.input).toEqual({ taskId: 'taskId' });
    expect(finish?.catches).toEqual([
      TaskErrors.ALREADY_DONE,
      TaskErrors.ARCHIVED,
    ]);
    expect(finish?.reply).toBe('Готово.');
    expect(def.actions.quick?.catches).toEqual([]);
    expect(def.normalize().actions).toEqual([
      {
        name: 'finish',
        label: 'Завершить',
        description: 'Завершает задачу из уведомления.',
        uc: 'completeTask',
        input: { taskId: 'taskId' },
        catches: ['TASK_ALREADY_DONE', 'TASK_ARCHIVED'],
        reply: 'Готово.',
      },
      {
        name: 'quick',
        label: 'Быстро',
        description: 'Действие без перехватов.',
        uc: 'completeTask',
        input: { taskId: 'taskId' },
        catches: [],
        reply: 'Сделано.',
      },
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
