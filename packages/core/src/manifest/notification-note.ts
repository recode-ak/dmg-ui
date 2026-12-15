import { DeclaredNote } from './declared-note';
import type { AnyNotificationDef } from './notification-def.types';
import type { NotificationNoteValue } from './notification-note.types';
import type { NoteSpec } from './screen-def.types';

export type { NotificationNoteValue } from './notification-note.types';

/**
 * Заметка действия уведомления: что ещё изменилось после действия
 * уведомления. Объявлена в Def уведомления, как заметка экрана (D-UI-175);
 * код уведомления выбирает её по входу и выходу UC действия (`done`), канал
 * показывает её подпись с подстановками из данных заметки после ответа
 * `reply` (D-UI-192).
 */
export class NotificationNote extends DeclaredNote {
  readonly notification: AnyNotificationDef;

  constructor(notification: AnyNotificationDef, name: string, spec: NoteSpec) {
    super(name, spec);
    this.notification = notification;
  }

  /**
   * Значение заметки для `done` кода уведомления: данные не по схеме —
   * ошибка программиста, бросок. У заметки без схемы данных нет.
   */
  with(data?: unknown): NotificationNoteValue {
    return {
      notification: this.notification,
      note: this.name,
      ...this.dataOf(this.notification.name, data),
    };
  }
}
