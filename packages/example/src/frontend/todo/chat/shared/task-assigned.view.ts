import { NotificationPresenter } from 'dmg-ui/chat-ui';
import { TaskAssignedNotificationDef } from '../../../../platform/ui';

/** «Тебе назначена задача» в диалоге: подпись уведомления и название. */
export const TaskAssignedView = NotificationPresenter.for(
  TaskAssignedNotificationDef,
  ({ title }) => `${TaskAssignedNotificationDef.label}: ${title}`,
);
