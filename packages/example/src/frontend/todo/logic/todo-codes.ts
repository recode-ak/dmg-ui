import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
  TasksSectionPlugDef,
  TodoUiModuleDef,
} from '../../../platform/ui';
import { TaskCardScreenCode } from './finish-tasks/task-card.scode';
import { AssignedTasksScreenCode } from './follow-assigned/assigned-tasks.scode';
import { TaskAssignedNotificationCode } from './shared/task-assigned.ncode';
import { TaskCompletedNotificationCode } from './shared/task-completed.ncode';
import { TaskListScreenCode } from './shared/task-list.scode';
import { TaskListPageCode } from './shared/task-list-page';
import { TasksSectionPlugCode } from './shared/tasks-section.pcode';
import { MainMenuScreenCode } from './start-work/main-menu.scode';
import type { TodoCodeOverrides } from './todo-codes.types';

/**
 * Реестр кода модуля `todo` примера: код экранов, уведомлений и раздела
 * профиля импортирован статически, кэш — свежий на каждый вызов; `over`
 * подменяет код отдельных узлов.
 */
export const todoCodes = (over: TodoCodeOverrides = {}): CodeLoaders =>
  CodeLoaders.of(TodoUiModuleDef, [
    CodeLoader.screen(TaskListScreenDef, async () => {
      if (over.list !== undefined) return over.list;
      return over.listPage === true
        ? new TaskListPageCode()
        : new TaskListScreenCode();
    }),
    CodeLoader.screen(
      TaskCardScreenDef,
      async () => over.card ?? new TaskCardScreenCode(),
    ),
    CodeLoader.screen(
      AssignedTasksScreenDef,
      async () => over.assigned ?? new AssignedTasksScreenCode(),
    ),
    CodeLoader.screen(
      MainMenuScreenDef,
      async () => over.menu ?? new MainMenuScreenCode(),
    ),
    CodeLoader.notification(
      TaskAssignedNotificationDef,
      async () => over.assignedNote ?? new TaskAssignedNotificationCode(),
    ),
    CodeLoader.notification(
      TaskCompletedNotificationDef,
      async () => over.completedNote ?? new TaskCompletedNotificationCode(),
    ),
    CodeLoader.plug(
      TasksSectionPlugDef,
      async () => over.section ?? new TasksSectionPlugCode(),
    ),
  ]);
