import { type AnyUiAppDef, AppCodeLoaders, ModuleRegistries } from 'dmg-ui';
import { profileCodes } from '../../frontend/profile/logic';
import {
  AssignedTasksScreenCode,
  MainMenuScreenCode,
  TaskAssignedNotificationCode,
  TaskCardScreenCode,
  TaskCompletedNotificationCode,
  TaskListScreenCode,
  TasksSectionPlugCode,
  todoCodes,
} from '../../frontend/todo/logic';
import {
  AccountSectionPlugCode,
  UserCardScreenCode,
  usersCodes,
} from '../../frontend/users/logic';
import { faultyCodes } from './modules/faulty/codes';
import { missingCodes } from './modules/missing/codes';

/**
 * Код web-приложения, подключённый статически: при сборке кусками код экрана
 * обязан лежать во входном куске — иначе его отказ оставил бы область пустой,
 * и «Повторить» было бы некому показать.
 */
export const webAppCodes = (app: AnyUiAppDef): AppCodeLoaders => {
  const modules = [
    todoCodes({
      list: new TaskListScreenCode(),
      card: new TaskCardScreenCode(),
      assigned: new AssignedTasksScreenCode(),
      menu: new MainMenuScreenCode(),
      assignedNote: new TaskAssignedNotificationCode(),
      completedNote: new TaskCompletedNotificationCode(),
      section: new TasksSectionPlugCode(),
    }),
    usersCodes({
      user: new UserCardScreenCode(),
      section: new AccountSectionPlugCode(),
    }),
    profileCodes(),
    faultyCodes(),
    missingCodes(),
  ];
  const required = ModuleRegistries.required(app);
  return AppCodeLoaders.of(
    app,
    modules.filter(({ module }) => required.includes(module)),
  );
};
