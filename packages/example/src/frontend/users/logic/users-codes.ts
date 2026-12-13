import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  AccountSectionPlugDef,
  UserCardScreenDef,
  UsersUiModuleDef,
} from '../../../platform/ui';
import type { UsersCodeOverrides } from './users-codes.types';

/**
 * Реестр кода модуля `users` примера: карточка и раздел профиля; `over`
 * подменяет код карточки или раздела.
 */
export const usersCodes = (over: UsersCodeOverrides = {}): CodeLoaders =>
  CodeLoaders.of(UsersUiModuleDef, [
    CodeLoader.screen(
      UserCardScreenDef,
      async () =>
        over.user ??
        new (await import('./view-user/user-card.scode')).UserCardScreenCode(),
    ),
    CodeLoader.plug(
      AccountSectionPlugDef,
      async () =>
        over.section ??
        new (
          await import('./shared/account-section.pcode')
        ).AccountSectionPlugCode(),
    ),
  ]);
