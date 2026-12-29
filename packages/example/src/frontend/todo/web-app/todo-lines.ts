import { ModuleViews } from 'dmg-ui/web-ui';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
  TodoUiModuleDef,
} from '../../../platform/ui';
import { screenLines } from '../../web-app-kit/screen-views';

/** Что показывают экраны задач: по виду на каждый экран модуля. */
export const todoViews = ModuleViews.of(TodoUiModuleDef, [
  screenLines(TaskListScreenDef, ({ tasks }) =>
    tasks.map((task) => `${task.title} — ${task.status}`),
  ),
  screenLines(TaskCardScreenDef, (data) => [JSON.stringify(data)]),
  screenLines(AssignedTasksScreenDef, ({ tasks }) =>
    tasks.map((task) => `${task.title} — ${task.status}`),
  ),
  screenLines(MainMenuScreenDef, () => []),
]);
