import { ModuleViews } from 'dmg-ui/web-ui';
import { UserCardScreenDef, UsersUiModuleDef } from '../../../platform/ui';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { screenShow } from '../../web-app-kit/screen-views';

export const usersViews = ModuleViews.of(UsersUiModuleDef, [
  screenShow(UserCardScreenDef, ({ userId, active }) => ({
    facts: [
      {
        label: SCREEN_WORDS.account,
        text: active ? SCREEN_WORDS.active : SCREEN_WORDS.off,
      },
      { label: SCREEN_WORDS.userId, text: userId },
    ],
    // «Закрыть» у карточки — каркаса.
    omit: ['close'],
  })),
]);
