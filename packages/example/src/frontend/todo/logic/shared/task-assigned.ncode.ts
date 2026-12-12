import { ok } from 'dmg-core';
import { ListAssignedTasksUcDef } from 'dmg-core/testing/example';
import {
  type Address,
  NotificationCode,
  type NotificationLoadContext,
} from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  type TaskAssignedNotificationDef,
} from '../../../../platform/ui';
import { TaskNote } from './task-note';
import { TaskPage } from './task-page';

type Note = typeof TaskAssignedNotificationDef;

/**
 * Код уведомления: название задачи — из поручений получателя
 * (`listAssignedTasks` от его имени), адрес задачи — для ссылки `details`
 * (D-UI-168); ссылка — экран «Назначенные мне».
 */
export class TaskAssignedNotificationCode extends NotificationCode<Note> {
  override async load({ payload, read }: NotificationLoadContext<Note>) {
    const listed = await read(ListAssignedTasksUcDef, {});
    if (!listed.ok) return listed;
    const note = new TaskNote(payload);
    const titled = note.titleIn(listed.value);
    if (!titled.ok) return titled;
    return ok({ ...titled.value, taskUrl: TaskPage.url(note.taskId) });
  }

  override links(): readonly Address[] {
    return [AssignedTasksScreenDef.at({})];
  }
}
