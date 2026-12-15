import type { AnyNotificationDef } from './notification-def.types';

/**
 * Значение заметки действия уведомления: объявившее уведомление, имя
 * заметки и данные по её схеме. Его возвращает `done` кода уведомления;
 * объявившее и данные сверяет исполнитель действий уведомления.
 */
export type NotificationNoteValue = {
  readonly notification: AnyNotificationDef;
  readonly note: string;
  readonly data?: unknown;
};
