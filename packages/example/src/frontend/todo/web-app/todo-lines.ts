import { ModuleViews } from 'dmg-ui/web-ui';
import {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
  TodoUiModuleDef,
} from '../../../platform/ui';
import { type ScreenShow, screenShow } from '../../web-app-kit/screen-views';
import { TODO_WORDS } from './todo-texts.const';

/** «Закрыть» — только у `side`, и это кнопка каркаса. */
const CLOSE = ['close'] as const;

type Row = {
  uuid: string;
  title: string;
  status: 'open' | 'done' | 'archived';
};

type PageRow = Row & {
  createdAt: number;
  completedAt?: number;
  assignment?: { assigneeId: string };
};

/** Имя человека по его id — даёт приложение. */
export type NameOf = (uuid: string) => string;

/**
 * Строки задач: у выполненной — только переход на неё; отметка — у открытой,
 * когда названы выбранные.
 */
const taskItems = (
  tasks: readonly Row[],
  selected: readonly string[],
): NonNullable<ScreenShow['items']> => ({
  list: 'tasks',
  none: TODO_WORDS.noTasks,
  pick: { form: 'toggle', field: 'taskId' },
  rows: tasks.map((task) => ({
    title: task.title,
    detail: TODO_WORDS.status[task.status],
    ...(task.status === 'open'
      ? {
          pick: { value: task.uuid, chosen: selected.includes(task.uuid) },
        }
      : { actions: ['open'] }),
  })),
});

/** Строка под названием на главном экране: чего ждёт задача и с каких пор. */
const lineOf = (task: PageRow, nameOf: NameOf): string => {
  if (task.status !== 'open') {
    return task.completedAt === undefined
      ? TODO_WORDS.status.done
      : TODO_WORDS.doneAt(task.completedAt);
  }
  return task.assignment === undefined
    ? TODO_WORDS.waiting(task.createdAt)
    : TODO_WORDS.assignedTo(nameOf(task.assignment.assigneeId));
};

/**
 * Строки главного экрана: открытую открывают и выполняют, сделанную только
 * открывают; отметка — у открытой.
 */
const pageItems = (
  tasks: readonly PageRow[],
  selected: readonly string[],
  nameOf: NameOf,
): NonNullable<ScreenShow['items']> => ({
  list: 'tasks',
  none: '',
  pick: { form: 'toggle', field: 'taskId' },
  rows: tasks.map((task) => ({
    title: task.title,
    detail: lineOf(task, nameOf),
    ...(task.status === 'open'
      ? {
          actions: ['open', 'complete'],
          pick: { value: task.uuid, chosen: selected.includes(task.uuid) },
        }
      : { actions: ['open'] }),
  })),
});

/** Сколько сделано — подпись свёрнутого списка; ничего — списка нет. */
const doneFact = (owned: readonly Row[]): NonNullable<ScreenShow['facts']> => {
  const count = owned.filter((task) => task.status !== 'open').length;
  return count === 0 ? [] : [{ label: TODO_WORDS.done, text: `${count}` }];
};

/** Что показывают экраны задач: по виду на каждый экран модуля. */
export const todoViews = (nameOf: NameOf) =>
  ModuleViews.of(TodoUiModuleDef, [
    screenShow(TaskListScreenDef, ({ tasks, owned }, { selected }) => ({
      items: pageItems(tasks, selected, nameOf),
      facts: doneFact(owned),
      // Переход к части по номеру человеку не нужен: есть «Дальше».
      omit: [...CLOSE, 'jumpTo'],
    })),
    screenShow(
      TaskCardScreenDef,
      ({ title, status, createdAt, assignment }) => ({
        title,
        facts: [
          { label: TODO_WORDS.state, text: TODO_WORDS.status[status] },
          { label: TODO_WORDS.added, text: TODO_WORDS.day(createdAt) },
          ...(assignment === undefined
            ? []
            : [
                {
                  label: TODO_WORDS.assigned,
                  text: nameOf(assignment.assigneeId),
                },
              ]),
        ],
        main: 'complete',
        // Поручить задачу учебному приложению некому: людей выбрать нечем.
        omit: ['assign'],
      }),
    ),
    screenShow(AssignedTasksScreenDef, ({ tasks }, { selected }) => ({
      // Подсказка зовёт отмечать: на пустом списке отмечать нечего.
      ...(tasks.length === 0 ? { noHint: true as const } : {}),
      items: taskItems(tasks, selected),
      omit: CLOSE,
    })),
    screenShow(MainMenuScreenDef, () => ({ omit: CLOSE })),
  ]);
