import { ModuleViews } from 'dmg-ui/web-ui';
import { UserCardScreenDef, UsersUiModuleDef } from '../../../platform/ui';
import { screenLines } from '../../web-app-kit/screen-views';

export const usersViews = ModuleViews.of(UsersUiModuleDef, [
  screenLines(UserCardScreenDef, ({ userId, active }) => [
    `Пользователь ${userId}`,
    active ? 'Учётная запись активна' : 'Учётная запись выключена',
  ]),
]);
