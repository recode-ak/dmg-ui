import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  AccountSectionPlugDef,
  UserCardScreenDef,
  UsersUiModuleDef,
} from '../../../platform/ui';
import { AccountSectionPlugCode } from './shared/account-section.pcode';
import type { UsersCodeOverrides } from './users-codes.types';
import { UserCardScreenCode } from './view-user/user-card.scode';

/**
 * Реестр кода модуля `users` примера: карточка и раздел профиля; `over`
 * подменяет код карточки или раздела.
 */
export const usersCodes = (over: UsersCodeOverrides = {}): CodeLoaders =>
  CodeLoaders.of(UsersUiModuleDef, [
    CodeLoader.screen(
      UserCardScreenDef,
      async () => over.user ?? new UserCardScreenCode(),
    ),
    CodeLoader.plug(
      AccountSectionPlugDef,
      async () => over.section ?? new AccountSectionPlugCode(),
    ),
  ]);
