import type { ModulePassport } from 'dmg-ui/web-ui';
import { UsersUiModuleDef } from '../../../platform/ui';
import { SHOWN_USER } from '../example-web-app.ui-app';

/** Кто смотрит меню: все его роли сразу или одна выбранная — список тот же. */
export type Viewer = {
  readonly uuid?: string;
  readonly roles: readonly string[];
};

/** Пробы сбоев — не разделы приложения: в меню им не место. */
const TRIAL: readonly string[] = ['/faulty', '/faulty-later', '/missing'];

/**
 * Меню по правам: «Человек» — тому, чья это карточка, и администратору,
 * остальное — всем, и гостю: закрытое отвечает «Войди, чтобы открыть». Меню —
 * подсказка, а не защита: адрес открыт любому, решает сервер. `trial` —
 * учебные сбои под страницей.
 */
export const menuOf = (
  passports: readonly ModulePassport[],
  viewer: Viewer,
): {
  readonly main: ModulePassport['menu'];
  readonly trial: ModulePassport['menu'];
} => {
  const card = viewer.uuid === SHOWN_USER || viewer.roles.includes('admin');
  const items = passports.flatMap((passport) =>
    passport.name === UsersUiModuleDef.name && !card ? [] : passport.menu,
  );
  return {
    main: items.filter((item) => !TRIAL.includes(item.href)),
    trial: items.filter((item) => TRIAL.includes(item.href)),
  };
};
