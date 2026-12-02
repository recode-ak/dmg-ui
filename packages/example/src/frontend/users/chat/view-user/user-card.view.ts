import { ScreenPresenter } from 'dmg-ui/chat-ui';
import { UserCardScreenDef } from '../../../../platform/ui';
import { UserPage } from '../../logic/shared/user-page';
import { AccountStatus } from '../shared/account-status';

/**
 * Карточка пользователя в диалоге: активна ли учётная запись и кнопка-ссылка
 * «Страница пользователя» (D-UI-142) — адрес из `userId` данных экрана.
 */
export const UserCardView = ScreenPresenter.of(UserCardScreenDef, {
  render: ({ data }, kit) =>
    kit.message(
      data === undefined
        ? UserCardScreenDef.label
        : [UserCardScreenDef.label, AccountStatus.line(data.active)].join('\n'),
      kit.options,
      data === undefined
        ? []
        : [kit.link(UserPage.label, UserPage.url(data.userId))],
    ),
});
