import type { ExampleUser } from 'dmg-core/testing/example';
import type { PlugCode, ScreenCode } from 'dmg-ui';
import type {
  AccountSectionPlugDef,
  UserCardScreenDef,
} from '../../../platform/ui';

/**
 * Подмена кода карточки пользователя и раздела профиля (тесты); без поля —
 * код примера.
 * Субъект кода — пользователь учебного приложения (`ExampleUser`).
 */
export type UsersCodeOverrides = {
  readonly user?: ScreenCode<typeof UserCardScreenDef, ExampleUser>;
  readonly section?: PlugCode<typeof AccountSectionPlugDef, ExampleUser>;
};
