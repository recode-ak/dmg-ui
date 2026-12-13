import { type DomainError, ok, type Result } from 'dmg-core';
import {
  type ExampleUser,
  ListTasksUcDef,
  TaskAr,
  TaskPolicy,
  TaskRules,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  Availability,
  type AvailabilityFns,
  type DataOf,
  type FieldChoices,
  type FieldValues,
  type LoadContext,
  ScreenCode,
  type StateOf,
} from 'dmg-ui';
import { TaskCardScreenDef, TaskListScreenDef } from '../../../../platform/ui';
import {
  listRow,
  TASK_PAGE_SIZE,
  TaskRows,
  TaskSelection,
} from '../../../../platform/ui/todo/shared/example-tasks';
import {
  EFFORT_CHOICES,
  LABEL_CHOICES,
  PRIORITY_CHOICES,
} from '../../../../platform/ui/todo/shared/task-form';

type List = typeof TaskListScreenDef;
type ListData = DataOf<List>;
type ListState = StateOf<List>;

/**
 * Код списка задач. Выполнять имеет смысл только выбранные открытые задачи
 * страницы: после выполнения выбор остаётся, но действие гаснет, а команда
 * не шлёт выполненные (иначе `TASK_ALREADY_DONE`). Доступность решает домен
 * на клиенте: предел открытых (`TaskRules`) над всеми задачами вызывающего и
 * Policy набора (`TaskPolicy`) над выбранными — те же правила, что у UC.
 * «Запланировать» — та же доступность и тот же UC, что у «Создать», но форма
 * шире: в домен уходит только название.
 */
export class TaskListScreenCode extends ScreenCode<List, ExampleUser> {
  /** Отметить можно только задачу из данных; чужой id выбор не меняет. */
  override readonly locals = {
    toggle: (
      state: ListState,
      data: ListData,
      input: { taskId: string },
    ): ListState => ({
      selected: new TaskSelection(data.tasks, state.selected).toggled(
        input.taskId,
      ),
    }),
  };

  override readonly actions: Partial<ActionSteps<List, ExampleUser>> = {
    create: {
      done: (_, output) =>
        TaskListScreenDef.exits.created.with({ taskId: output.taskId }),
    },
    plan: {
      // UC создания принимает только название: остальные поля формы —
      // учебная нагрузка, в домен они не идут.
      command: ({ input }) => ({ title: input.title }),
      done: (_, output) =>
        TaskListScreenDef.exits.created.with({ taskId: output.taskId }),
    },
    open: { done: ({ input }) => TaskCardScreenDef.at(input) },
    // Выполнить задачу строки — список остаётся на месте; уже выполненная
    // задача — `ALREADY_DONE` из `catches`, ответ отказа.
    complete: {
      command: ({ input }) => ({ taskId: input.taskId }),
      done: ({ params }) => TaskListScreenDef.at(params),
    },
    completeSelected: {
      command: ({ data, state }) => ({
        taskIds: new TaskSelection(data.tasks, state.selected).openIds(),
      }),
      // Заметка экрана (D-UI-175): сколько выполнено — после успеха;
      // задачу успели выполнить раньше — список на месте с объяснением.
      // `caught` зовётся только для кода из `catches` без поля: у списка
      // это один `ALREADY_DONE` (`TOO_MANY_OPEN` привязан к полю).
      done: ({ params, data, state }) => ({
        to: TaskListScreenDef.at(params),
        note: TaskListScreenDef.notes.completed.with({
          count: new TaskSelection(data.tasks, state.selected).openIds().length,
        }),
      }),
      caught: ({ params }) => ({
        to: TaskListScreenDef.at(params),
        note: TaskListScreenDef.notes.alreadyDone.with(),
      }),
    },
    jumpTo: {
      done: ({ input }) => TaskListScreenDef.at({ page: input.part - 1 }),
    },
    next: {
      done: ({ params }) => TaskListScreenDef.at({ page: params.page + 1 }),
    },
    prev: {
      done: ({ params }) => TaskListScreenDef.at({ page: params.page - 1 }),
    },
    close: { done: () => TaskListScreenDef.exits.closed.with() },
  };

  override readonly availability: Partial<AvailabilityFns<List, ExampleUser>> =
    {
      create: ({ data }) =>
        Availability.rule(TaskRules.rules.withinOpenLimit, {
          ownerTasks: data.owned.map((row) => TaskAr.readonly(row)),
        }),
      plan: ({ data }) =>
        Availability.rule(TaskRules.rules.withinOpenLimit, {
          ownerTasks: data.owned.map((row) => TaskAr.readonly(row)),
        }),
      completeSelected: ({ data, state, subject }) =>
        Availability.given(
          new TaskSelection(data.tasks, state.selected).openTasks(),
          'Отметь открытые задачи',
          (tasks) =>
            Availability.policy(TaskPolicy.rules.canManageAll, subject, {
              tasks,
            }),
        ),
      open: ({ data }) => Availability.when(data.tasks.length > 0, 'Задач нет'),
      complete: ({ data }) =>
        Availability.when(data.tasks.length > 0, 'Задач нет'),
      toggle: ({ data }) =>
        Availability.when(data.tasks.length > 0, 'Задач нет'),
      next: ({ data }) => Availability.when(data.hasMore, 'Дальше задач нет'),
      prev: ({ data }) =>
        Availability.when(data.hasPrev, 'Это первая страница'),
    };

  override async load({
    params,
    read,
  }: LoadContext<List>): Promise<Result<ListData, DomainError>> {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    const rows = new TaskRows(listed.value).all;
    const from = params.page * TASK_PAGE_SIZE;
    return ok({
      tasks: rows.slice(from, from + TASK_PAGE_SIZE).map(listRow),
      owned: [...rows],
      hasMore: rows.length > from + TASK_PAGE_SIZE,
      hasPrev: params.page > 0,
    });
  }

  override initialState(): ListState {
    return { selected: [] };
  }

  override choices(name: string, data: ListData): FieldChoices {
    if (name === 'plan')
      return {
        priority: PRIORITY_CHOICES,
        labels: LABEL_CHOICES,
        effort: EFFORT_CHOICES,
      };
    if (name !== 'toggle') return {};
    return {
      taskId: data.tasks.map((task) => ({
        value: task.uuid,
        label: task.title,
      })),
    };
  }

  override defaults(name: string): FieldValues {
    if (name === 'plan') return { priority: 'normal', remindMe: false };
    return name === 'create' ? { title: 'Новая задача' } : {};
  }
}
