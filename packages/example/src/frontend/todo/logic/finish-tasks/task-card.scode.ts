import { type DomainError, ok, type Result } from 'dmg-core';
import {
  type ExampleUser,
  ListTasksUcDef,
  TaskAr,
  TaskErrors,
  TaskPolicy,
} from 'dmg-core/testing/example';
import {
  type ActionEditing,
  type ActionSteps,
  Availability,
  type AvailabilityFns,
  type DataOf,
  type FieldChoices,
  type FieldValues,
  type LoadContext,
  ScreenCode,
} from 'dmg-ui';
import { TaskCardScreenDef, TaskListScreenDef } from '../../../../platform/ui';
import { TaskRows } from '../../../../platform/ui/todo/shared/example-tasks';
import {
  LABEL_CHOICES,
  PRIORITY_CHOICES,
} from '../../../../platform/ui/todo/shared/task-form';

type Card = typeof TaskCardScreenDef;
type CardData = DataOf<Card>;

/**
 * Код карточки задачи; экран без состояния — `initialState` не нужен.
 * «Выполнить», «Назначить», «Править» и «Напомнить» решает Policy задачи
 * (`canManage`) над `TaskAr.readonly` из данных, «Выполнить», «Править» и
 * «Напомнить» — ещё и статус задачи; «Править» и «Напомнить» — без своего UC.
 * Версия строки уходит режимом правки: «Выполнить» с ней проверяет
 * `expectedVersion` в домене.
 */
export class TaskCardScreenCode extends ScreenCode<Card, ExampleUser> {
  override readonly actions: Partial<ActionSteps<Card, ExampleUser>> = {
    back: { done: () => TaskListScreenDef.at({ page: 0 }) },
    complete: {
      command: ({ params, expectedVersion }) => ({
        taskId: params.taskId,
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      }),
      done: ({ params }) => TaskCardScreenDef.at(params),
    },
    assign: {
      command: ({ params, input }) => ({
        taskId: params.taskId,
        assigneeId: input.assigneeId,
      }),
      done: ({ params }) => TaskCardScreenDef.at(params),
    },
    edit: { done: ({ params }) => TaskCardScreenDef.at(params) },
    remind: { done: ({ params }) => TaskCardScreenDef.at(params) },
  };

  override readonly availability: Partial<AvailabilityFns<Card, ExampleUser>> =
    {
      complete: ({ data, subject }) => {
        const task = TaskAr.readonly(data);
        return Availability.all(
          Availability.policy(TaskPolicy.rules.canManage, subject, { task }),
          Availability.when(task.isOpen(), 'Задача уже выполнена'),
        );
      },
      remind: ({ data, subject }) => {
        const task = TaskAr.readonly(data);
        return Availability.all(
          Availability.policy(TaskPolicy.rules.canManage, subject, { task }),
          Availability.when(task.isOpen(), 'Задача уже выполнена'),
        );
      },
      edit: ({ data, subject }) => {
        const task = TaskAr.readonly(data);
        return Availability.all(
          Availability.policy(TaskPolicy.rules.canManage, subject, { task }),
          Availability.when(task.isOpen(), 'Задача уже выполнена'),
        );
      },
      assign: ({ data, subject }) =>
        Availability.policy(TaskPolicy.rules.canManage, subject, {
          task: TaskAr.readonly(data),
        }),
    };

  /** Карточка ищет задачу в списке вызывающего; нет — `TASK_NOT_FOUND`. */
  override async load({
    params,
    read,
  }: LoadContext<Card>): Promise<Result<CardData, DomainError>> {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    const task = new TaskRows(listed.value).find(params.taskId);
    return task === undefined
      ? TaskErrors.NOT_FOUND.err({ taskId: params.taskId })
      : ok(task);
  }

  override choices(name: string): FieldChoices {
    if (name !== 'edit') return {};
    return { priority: PRIORITY_CHOICES, labels: LABEL_CHOICES };
  }

  /**
   * Начальные значения правки — из данных строки. Секрета задачи в учебном
   * домене нет: код доступа помечен заданным константой — в вид идёт только
   * «задано», значение в форму не попадает.
   */
  override defaults(name: string, data: CardData): FieldValues {
    if (name !== 'edit') return {};
    return {
      title: data.title,
      priority: 'normal',
      labels: ['work'],
      accessCode: 'задан',
    };
  }

  /** Версия строки, которую человек видел: её несут «Править» и «Выполнить». */
  override editing(name: string, data: CardData): ActionEditing | undefined {
    return name === 'edit' || name === 'complete'
      ? { version: data.version }
      : undefined;
  }
}
