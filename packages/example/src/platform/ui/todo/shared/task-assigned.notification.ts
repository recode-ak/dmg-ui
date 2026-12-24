import {
  CompleteTaskUcDef,
  ListAssignedTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { NotificationDef } from 'dmg-ui';
import * as v from 'valibot';
import { AssignedTasksScreenDef } from '../follow-assigned/assigned-tasks.screen';
import { ASSIGNER, OWNER, TASK_A } from './example-tasks';

/**
 * Исполнитель узнаёт о назначении: получатель — из payload события. Адрес
 * задачи кладёт код уведомления; кнопку-ссылку объявляет действие `details`
 * (D-UI-168). После «Выполнить» код выбирает заметку `completed`: `reply`
 * говорит, что сделано, заметка — что ещё изменилось; сообщение уведомления
 * правится ими двумя строками.
 */
export const TaskAssignedNotificationDef = NotificationDef.define({
  name: 'taskAssigned',
  label: 'Тебе назначена задача',
  description: 'Исполнитель узнаёт о назначенной ему задаче.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  audience: ['Исполнителю'],
  reads: [ListAssignedTasksUcDef],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название задачи')),
    /**
     * Адрес задачи для ссылки `details`. Адреса может не быть — ссылка
     * необязательна: нет адреса — нет кнопки (D-UI-168). Обязательное поле
     * здесь тоже допустимо: необязательность — выбор этого уведомления, а не
     * правило поля ссылки.
     */
    taskUrl: v.optional(v.pipe(v.string(), v.description('Адрес задачи'))),
  }),
  links: () => [AssignedTasksScreenDef],
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Исполнитель отмечает назначенную ему задачу выполненной.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      catches: [TaskErrors.ALREADY_DONE],
      // Подстановка из данных уведомления получателя (D-UI-175).
      reply: 'Задача «{title}» выполнена.',
    },
    details: {
      label: 'Открыть задачу',
      description: 'Ссылка на задачу в учебном приложении.',
      link: 'taskUrl',
    },
  },
  notes: {
    completed: {
      label: '🔗 В карточке задачи она тоже отмечена: {taskUrl}',
      description:
        'Исполнитель выполнил задачу из уведомления: карточка задачи тоже отмечена, ссылка на неё вместо снятой кнопки.',
      // Данные — из входа UC действия: код уведомления строит адрес по `taskId`.
      data: v.object({
        taskUrl: v.pipe(v.string(), v.description('Адрес задачи')),
      }),
    },
  },
  examples: {
    sample: {
      label: 'Назначение',
      description: 'Назначена задача «Хлеб».',
      data: { title: 'Хлеб', taskUrl: `https://example.org/tasks/${TASK_A}` },
      // Payload события — по желанию: с ним превью несёт кнопку перехода
      // из `links` кода (D-UI-183).
      payload: { taskId: TASK_A, ownerId: ASSIGNER, assigneeId: OWNER },
    },
  },
});
