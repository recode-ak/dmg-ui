import { PageNotePresenter } from 'dmg-ui/web-ui';
import { TaskAssignedNotificationDef } from '../../../../platform/ui';

/** «Тебе назначена задача»: подпись уведомления и название. */
export const TaskAssignedView = PageNotePresenter.for(
  TaskAssignedNotificationDef,
  ({ title }) => `${TaskAssignedNotificationDef.label}: ${title}`,
);
