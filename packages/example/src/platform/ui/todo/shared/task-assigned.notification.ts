import {
  CompleteTaskUcDef,
  ListAssignedTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { NotificationDef } from 'dmg-ui';
import * as v from 'valibot';
import { AssignedTasksScreenDef } from '../follow-assigned/assigned-tasks.screen';

/** Исполнитель узнаёт о назначении: получатель — из payload события. */
export const TaskAssignedNotificationDef = NotificationDef.define({
  name: 'taskAssigned',
  label: 'Тебе назначена задача',
  description: 'Исполнитель узнаёт о назначенной ему задаче.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  reads: [ListAssignedTasksUcDef],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название задачи')),
  }),
  links: () => [AssignedTasksScreenDef],
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Исполнитель отмечает назначенную ему задачу выполненной.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      catches: [TaskErrors.ALREADY_DONE],
      reply: 'Задача выполнена.',
    },
  },
  examples: {
    sample: {
      label: 'Назначение',
      description: 'Назначена задача «Хлеб».',
      data: { title: 'Хлеб' },
    },
  },
});
