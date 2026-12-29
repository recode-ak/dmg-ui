import { ModuleViews } from 'dmg-ui/web-ui';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
  TodoUiModuleDef,
} from '../../../platform/ui';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { type ScreenShow, screenShow } from '../../web-app-kit/screen-views';

/** «Закрыть» — только у `side`, и это кнопка каркаса. */
const CLOSE = ['close'] as const;

type Row = {
  uuid: string;
  title: string;
  status: 'open' | 'done' | 'archived';
};

/**
 * Строки задач: у выполненной — только переход на неё; отметка — у открытой,
 * когда названы выбранные.
 */
const taskItems = (
  tasks: readonly Row[],
  selected: readonly string[],
): NonNullable<ScreenShow['items']> => ({
  list: 'tasks',
  none: SCREEN_WORDS.noTasks,
  pick: { form: 'toggle', field: 'taskId' },
  rows: tasks.map((task) => ({
    title: task.title,
    detail: SCREEN_WORDS[task.status],
    ...(task.status === 'open'
      ? {
          pick: { value: task.uuid, chosen: selected.includes(task.uuid) },
        }
      : { actions: ['open'] }),
  })),
});

/** Что показывают экраны задач: по виду на каждый экран модуля. */
export const todoViews = ModuleViews.of(TodoUiModuleDef, [
  screenShow(TaskListScreenDef, ({ tasks }, { selected }) => ({
    items: taskItems(tasks, selected),
    omit: CLOSE,
  })),
  screenShow(TaskCardScreenDef, ({ title, status }) => ({
    facts: [
      { label: SCREEN_WORDS.title, text: title },
      {
        label: SCREEN_WORDS.state,
        text: SCREEN_WORDS[status],
      },
    ],
  })),
  screenShow(AssignedTasksScreenDef, ({ tasks }, { selected }) => ({
    items: taskItems(tasks, selected),
    omit: CLOSE,
  })),
  screenShow(MainMenuScreenDef, () => ({ omit: CLOSE })),
]);
