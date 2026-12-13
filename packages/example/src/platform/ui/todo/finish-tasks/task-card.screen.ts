import { F } from 'dmg-core';
import {
  AssignTaskUcDef,
  CompleteTaskUcDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { type AnyScreenDef, fieldShow, ScreenDef } from 'dmg-ui';
import * as v from 'valibot';
import { exampleTask, TASK_A, TASK_B, taskRow } from '../shared/example-tasks';
import {
  ACCESS_CODE_SCHEMA,
  LABELS_SCHEMA,
  PRIORITY_SCHEMA,
  REASON_SCHEMA,
  TITLE_SCHEMA,
} from '../shared/task-form';
import { TaskListScreenDef } from '../shared/task-list.screen';

/**
 * Карточка задачи владельца: выполнение (по Policy задачи; у выполненной —
 * отключено), назначение исполнителя — текстовый вход, правка формы, напоминание (булево и дата, без UC),
 * возврат к списку.
 */
export const TaskCardScreenDef = ScreenDef.define({
  name: 'taskCard',
  label: 'Задача',
  description: 'Карточка одной задачи.',
  params: v.strictObject({ taskId: F.uuid('задачи') }),
  reads: [ListTasksUcDef],
  data: taskRow,
  actions: {
    back: {
      label: 'К списку',
      description: 'Возврат к списку задач.',
      back: true,
      to: (): readonly AnyScreenDef[] => [TaskListScreenDef],
    },
    complete: {
      label: 'Выполнить',
      description: 'Отмечает задачу выполненной.',
      uc: CompleteTaskUcDef,
    },
    assign: {
      label: 'Назначить',
      description: 'Назначает исполнителя задачи.',
      uc: AssignTaskUcDef,
      fields: [
        {
          name: 'assigneeId',
          meaning: { label: 'Исполнитель', hint: 'Кому поручить задачу' },
        },
      ],
    },
    edit: {
      label: 'Править',
      description:
        'Правка названия, приоритета, меток, причины и кода доступа задачи.',
      input: v.object({
        title: TITLE_SCHEMA,
        priority: PRIORITY_SCHEMA,
        reason: REASON_SCHEMA,
        labels: LABELS_SCHEMA,
        accessCode: ACCESS_CODE_SCHEMA,
      }),
    },
    remind: {
      label: 'Напомнить',
      description: 'Напоминание о задаче.',
      input: v.object({
        urgent: F.meaning(
          v.pipe(
            v.boolean(),
            v.description('Срочное напоминание придёт сразу'),
          ),
          { label: 'Срочно', hint: 'Срочное напоминание придёт сразу' },
        ),
        remindOn: F.meaning(
          v.pipe(
            v.string(),
            v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
            v.description('День напоминания'),
            // Дату вводят по образцу — экран показывает пример (D-UI-160).
            fieldShow({ example: true }),
          ),
          { label: 'Когда', hint: 'День напоминания', example: '2026-12-31' },
        ),
      }),
    },
  },
  refresh: [
    {
      event: TaskEvents.completed,
      params: { taskId: 'taskId' },
      subject: 'ownerId',
    },
  ],
  examples: {
    open: {
      label: 'Открытая задача',
      description: 'Задачу можно выполнить.',
      params: { taskId: TASK_A },
      data: exampleTask(TASK_A, 'Хлеб', 'open'),
    },
    done: {
      label: 'Выполненная задача',
      description: 'Выполнить уже нельзя.',
      params: { taskId: TASK_B },
      data: exampleTask(TASK_B, 'Молоко', 'done'),
    },
  },
});
