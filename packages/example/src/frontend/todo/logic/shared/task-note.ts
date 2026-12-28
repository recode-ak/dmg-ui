// Общая часть кода двух уведомлений о задаче: `taskId` из payload и
// название задачи среди поручений получателя.

/** Задача из `listAssignedTasks`: нужны только `uuid` и название. */
type AssignedTask = { readonly uuid: string; readonly title: string };

/** Уведомление о задаче из payload события: тип payload — по событию Def (`NotificationPayloadOf`). */
export class TaskNote {
  readonly taskId: string;

  constructor(payload: { readonly taskId: string }) {
    this.taskId = payload.taskId;
  }

  /** Данные уведомления; задачи среди поручений нет — `undefined`: «не нужно» это или отказ, решает код уведомления (D-UI-235). */
  titleIn(tasks: readonly AssignedTask[]): { title: string } | undefined {
    const task = tasks.find((row) => row.uuid === this.taskId);
    return task && { title: task.title };
  }
}
