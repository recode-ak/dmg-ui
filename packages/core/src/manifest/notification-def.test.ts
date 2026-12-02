import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import { GetTaskUcDef } from 'dmg-core/testing/example';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from 'dmg-ui/example';
import { UiScene } from '../../testing/ui-arch';

describe('NotificationDef', () => {
  test('форма: событие, получатели, чтения, данные, ссылки и примеры', () => {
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
      examples: ['sample'],
    });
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
