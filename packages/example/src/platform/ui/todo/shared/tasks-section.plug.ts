import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { PlugDef } from 'dmg-ui';
import * as v from 'valibot';
import { ProfileSectionSocketDef } from '../../profile/check-profile/profile-section.socket';
import { exampleTask, OWNER, TASK_A, taskRow } from './example-tasks';
import { TITLE_SCHEMA } from './task-form';

/** Ещё две открытые задачи примера на пределе открытых. */
const LIMIT_TASKS = [
  exampleTask('2f4e6a8c-1b3d-4f5a-9c7e-0d2b4f6a8c1e', 'Сыр', 'open'),
  exampleTask('6c8e0a2b-4d6f-4a1c-8e3b-5f7a9c1e3d5b', 'Чай', 'open'),
];

/**
 * Вклад модуля задач в «Мой профиль» (место «раздел профиля»): открытые
 * задачи владельца, «Выполнить все» одним нажатием с подтверждением и
 * «Добавить задачу» с вводом названия — доступна в пределе открытых задач
 * (правило `withinOpenLimit` над задачами показа). Заметки — после успеха и
 * когда задачу успели выполнить раньше.
 */
export const TasksSectionPlugDef = PlugDef.define({
  name: 'tasksSection',
  label: 'Мои задачи',
  description: 'Раздел профиля: открытые задачи владельца.',
  socket: ProfileSectionSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  // Те события, после которых меняется число открытых задач владельца.
  refresh: [
    { event: TaskEvents.created, params: { userId: 'ownerId' } },
    { event: TaskEvents.completed, params: { userId: 'ownerId' } },
  ],
  data: v.object({
    open: v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.description('Сколько открытых задач'),
    ),
    owned: v.pipe(
      v.array(taskRow),
      v.description(
        'Открытые задачи владельца — их выполняет «Выполнить все», по ним предел открытых',
      ),
    ),
  }),
  texts: { title: '📋 Мои задачи', lines: ['Открытых задач: {open}'] },
  variants: {
    completeAll: {
      label: '✅ Выполнить все',
      description: 'Отмечает все открытые задачи владельца выполненными.',
      effect: 'отметит выполненными открытые задачи: {open}',
      uc: CompleteTasksUcDef,
      confirm: {
        label: 'Выполнить все открытые задачи?',
        description: 'Выполненную задачу нельзя вернуть в работу.',
      },
      done: '✅ Выполнено задач: {open}',
      catches: [
        {
          error: TaskErrors.ALREADY_DONE,
          note: 'ℹ️ Часть задач уже выполнена — раздел обновлён.',
        },
      ],
    },
    add: {
      label: '➕ Добавить задачу',
      description: 'Новая задача в списке владельца.',
      effect: 'добавит задачу в твой список',
      uc: CreateTaskUcDef,
      input: v.object({ title: TITLE_SCHEMA }),
      done: '✅ Задача добавлена',
    },
  },
  examples: {
    one: {
      label: 'Одна открытая',
      description: 'У владельца одна открытая задача — добавить можно.',
      given: { userId: OWNER },
      data: { open: 1, owned: [exampleTask(TASK_A, 'Хлеб', 'open')] },
    },
    atLimit: {
      label: 'На пределе',
      description: 'Открытых задач столько, сколько позволяет предел.',
      given: { userId: OWNER },
      data: {
        open: 3,
        owned: [exampleTask(TASK_A, 'Хлеб', 'open'), ...LIMIT_TASKS],
      },
    },
  },
});
