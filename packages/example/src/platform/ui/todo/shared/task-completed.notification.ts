import {
  GetTaskAssigneeUcDef,
  ListAssignedTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { NotificationDef } from 'dmg-ui';
import * as v from 'valibot';
import { AssignedTasksScreenDef } from '../follow-assigned/assigned-tasks.screen';
import { OWNER, TASK_A } from './example-tasks';

/**
 * Исполнитель узнаёт, что поручение выполнено. В payload события
 * исполнителя нет: получателя находит системный query UC (`from: 'query'`).
 */
export const TaskCompletedNotificationDef = NotificationDef.define({
  name: 'taskCompleted',
  label: 'Поручение выполнено',
  description: 'Исполнитель узнаёт, что назначенная ему задача выполнена.',
  event: TaskEvents.completed,
  recipients: {
    from: 'query',
    uc: GetTaskAssigneeUcDef,
    input: { taskId: 'taskId' },
    fields: ['assigneeId'],
  },
  audience: ['Исполнителю'],
  reads: [ListAssignedTasksUcDef],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название задачи')),
  }),
  // Своя подпись ссылки: что там сделать, а не заголовок экрана (R-32 п. 1).
  links: () => [
    { screen: AssignedTasksScreenDef, label: '📋 Остальные мои задачи' },
  ],
  examples: {
    sample: {
      label: 'Выполнение',
      description: 'Выполнена задача «Сыр».',
      data: { title: 'Сыр' },
      // С payload превью зовёт `links` кода — снимок с кнопкой перехода (UI-51).
      payload: { taskId: TASK_A, ownerId: OWNER },
    },
  },
});
