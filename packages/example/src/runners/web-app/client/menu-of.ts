import type { ModulePassport } from 'dmg-ui/web-ui';
import { UsersUiModuleDef } from '../../../platform/ui';
import { SHOWN_USER } from '../example-web-app.ui-app';

/** Кто смотрит меню: все его роли сразу или одна выбранная — список тот же. */
export type Viewer = {
  readonly uuid?: string;
  readonly roles: readonly string[];
};

/**
 * Меню по правам: «Человек» — тому, чья это карточка, и администратору,
 * остальное — всем, и гостю: закрытое отвечает «Войди, чтобы открыть». Меню —
 * подсказка, а не защита: адрес открыт любому, решает сервер.
 */
export const menuOf = (
  passports: readonly ModulePassport[],
  viewer: Viewer,
): ModulePassport['menu'] => {
  const card = viewer.uuid === SHOWN_USER || viewer.roles.includes('admin');
  return passports.flatMap((passport) =>
    passport.name === UsersUiModuleDef.name && !card ? [] : passport.menu,
  );
};
