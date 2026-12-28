import { ok } from 'dmg-core';
import { ListAssignedTasksUcDef, TaskErrors } from 'dmg-core/testing/example';
import {
  type Address,
  NotificationCode,
  type NotificationLoadContext,
} from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  type TaskCompletedNotificationDef,
} from '../../../../platform/ui';
import { TaskNote } from './task-note';

type Note = typeof TaskCompletedNotificationDef;

/**
 * Код уведомления: название задачи — из поручений получателя
 * (`listAssignedTasks` от его имени); ссылка — экран «Назначенные мне».
 */
export class TaskCompletedNotificationCode extends NotificationCode<Note> {
  override async load({ payload, read }: NotificationLoadContext<Note>) {
    const listed = await read(ListAssignedTasksUcDef, {});
    if (!listed.ok) return listed;
    const note = new TaskNote(payload);
    const titled = note.titleIn(listed.value);
    // Выполненную задачу могли сразу убрать в архив: писать есть о чём, но
    // название не прочитать — отказ, а не «не нужно».
    if (titled === undefined) {
      return TaskErrors.NOT_FOUND.err({ taskId: note.taskId });
    }
    return ok(titled);
  }

  override links(): readonly Address[] {
    return [AssignedTasksScreenDef.at({})];
  }
}
