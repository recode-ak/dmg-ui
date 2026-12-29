import { ModuleViews } from 'dmg-ui/web-ui';
import { UserCardScreenDef, UsersUiModuleDef } from '../../../platform/ui';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { screenShow } from '../../web-app-kit/screen-views';

export const usersViews = (nameOf: (uuid: string) => string) =>
  ModuleViews.of(UsersUiModuleDef, [
    screenShow(UserCardScreenDef, ({ userId, active }) => ({
      before: SCREEN_WORDS.account,
      title: nameOf(userId),
      below: active ? SCREEN_WORDS.active : SCREEN_WORDS.off,
      // «Закрыть» у карточки — каркаса.
      omit: ['close'],
    })),
  ]);
