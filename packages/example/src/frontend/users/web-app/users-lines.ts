import { ModuleViews } from 'dmg-ui/web-ui';
import { UserCardScreenDef, UsersUiModuleDef } from '../../../platform/ui';
import { screenShow } from '../../web-app-kit/screen-views';
import { USERS_WORDS } from './users-texts.const';

export const usersViews = (nameOf: (uuid: string) => string) =>
  ModuleViews.of(UsersUiModuleDef, [
    screenShow(UserCardScreenDef, ({ userId, active }) => ({
      before: USERS_WORDS.account,
      title: nameOf(userId),
      below: active ? USERS_WORDS.active : USERS_WORDS.off,
      // «Закрыть» у карточки — каркаса.
      omit: ['close'],
    })),
  ]);
