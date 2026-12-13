import { F } from 'dmg-core';
import {
  CompleteTasksUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import { PlugDef } from 'dmg-ui';
import * as v from 'valibot';
import { ProfileSectionSocketDef } from '../../profile/check-profile/profile-section.socket';

/**
 * Вклад модуля задач в «Мой профиль» (место «раздел профиля»): открытые
 * задачи владельца и «Выполнить все» одним нажатием с подтверждением.
 * Заметки — после успеха и когда задачу успели выполнить раньше.
 */
export const TasksSectionPlugDef = PlugDef.define({
  name: 'tasksSection',
  label: 'Мои задачи',
  description: 'Раздел профиля: открытые задачи владельца.',
  socket: ProfileSectionSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  data: v.object({
    open: v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.description('Сколько открытых задач'),
    ),
    ids: v.pipe(
      v.array(F.uuid('открытой задачи')),
      v.description('Открытые задачи владельца'),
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
  },
});
