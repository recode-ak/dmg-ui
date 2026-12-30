import type { ExampleUser } from 'dmg-core/testing/example';
import type { NotificationCode, PlugCode, ScreenCode } from 'dmg-ui';
import type {
  AssignedTasksScreenDef,
  MainMenuScreenDef,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
  TasksSectionPlugDef,
} from '../../../platform/ui';

/**
 * Подмена кода экранов, уведомлений и раздела профиля модуля `todo`
 * (тесты и web-приложение); без поля — код примера. Субъект кода — пользователь учебного
 * приложения (`ExampleUser`).
 */
export type TodoCodeOverrides = {
  readonly list?: ScreenCode<typeof TaskListScreenDef, ExampleUser>;
  /** Список со своими порядком и порцией страницы; `list` сильнее. */
  readonly listPage?: boolean;
  readonly card?: ScreenCode<typeof TaskCardScreenDef, ExampleUser>;
  readonly assigned?: ScreenCode<typeof AssignedTasksScreenDef, ExampleUser>;
  readonly menu?: ScreenCode<typeof MainMenuScreenDef, ExampleUser>;
  readonly assignedNote?: NotificationCode<typeof TaskAssignedNotificationDef>;
  readonly completedNote?: NotificationCode<
    typeof TaskCompletedNotificationDef
  >;
  readonly section?: PlugCode<typeof TasksSectionPlugDef, ExampleUser>;
};
