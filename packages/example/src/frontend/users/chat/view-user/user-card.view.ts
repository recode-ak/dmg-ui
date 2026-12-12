import { ScreenPresenter } from 'dmg-ui/chat-ui';
import { UserCardScreenDef } from '../../../../platform/ui';
import { AccountStatus } from '../shared/account-status';

/**
 * Карточка пользователя в диалоге: активна ли учётная запись. Кнопку-ссылку
 * «Страница пользователя» ставит сборщик показа из действия-ссылки `page`
 * (D-UI-168).
 */
export const UserCardView = ScreenPresenter.of(UserCardScreenDef, {
  render: ({ data }, kit) =>
    kit.message(
      data === undefined
        ? UserCardScreenDef.label
        : [UserCardScreenDef.label, AccountStatus.line(data.active)].join('\n'),
    ),
});
