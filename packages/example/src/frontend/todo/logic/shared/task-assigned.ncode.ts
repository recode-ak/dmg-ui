import { ok } from 'dmg-core';
import { ListAssignedTasksUcDef } from 'dmg-core/testing/example';
import {
  type Address,
  NotificationCode,
  type NotificationDone,
  type NotificationLoadContext,
  type NotificationNoteValue,
} from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  TaskAssignedNotificationDef,
} from '../../../../platform/ui';
import { TaskNote } from './task-note';
import { TaskPage } from './task-page';

type Note = typeof TaskAssignedNotificationDef;

/**
 * Код уведомления: название задачи — из поручений получателя
 * (`listAssignedTasks` от его имени), адрес задачи — для ссылки `details`
 * (D-UI-168); ссылка — экран «Назначенные мне»; после «Выполнить» —
 * заметка `completed` с адресом задачи из входа UC.
 */
export class TaskAssignedNotificationCode extends NotificationCode<Note> {
  override async load({ payload, read }: NotificationLoadContext<Note>) {
    const listed = await read(ListAssignedTasksUcDef, {});
    if (!listed.ok) return listed;
    const note = new TaskNote(payload);
    const titled = note.titleIn(listed.value);
    // Поручение сняли раньше доставки: звать уже не на что.
    if (titled === undefined) return ok(undefined);
    return ok({ ...titled, taskUrl: TaskPage.url(note.taskId) });
  }

  override links(): readonly Address[] {
    return [AssignedTasksScreenDef.at({})];
  }

  override done(done: NotificationDone<Note>): NotificationNoteValue {
    switch (done.action) {
      // `action` сужает `done`: вход и выход — `completeTask`. Выход пуст,
      // данные заметки — из входа.
      case 'complete':
        return TaskAssignedNotificationDef.notes.completed.with({
          taskUrl: TaskPage.url(done.input.taskId),
        });
    }
  }
}
