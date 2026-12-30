import { PageNotePresenter } from 'dmg-ui/web-ui';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from '../../../platform/ui';

/** Слова уведомлений модуля: подпись уведомления рядом ставит каркас. */
export const todoNotes = [
  PageNotePresenter.for(TaskAssignedNotificationDef, ({ title }) => title),
  PageNotePresenter.for(TaskCompletedNotificationDef, ({ title }) => title),
];
