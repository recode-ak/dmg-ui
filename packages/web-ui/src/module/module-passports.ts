import { type AnyUiAppDef, type AnyUiModuleDef, AppScreens } from 'dmg-ui';
import { PagePath } from '../url/page-path';
import type { PageRouteDef } from '../url/page-route-def';
import { MODULE_CONTRACT } from './module.const';
import type { ModulePassport } from './module.types';

/** Маршрут вместе с разобранным путём и модулем-хозяином экрана входа. */
type Owned = {
  readonly route: PageRouteDef;
  readonly path: PagePath;
  readonly module: AnyUiModuleDef;
};

const owned = (app: AnyUiAppDef, route: PageRouteDef): Owned => {
  const entry = Object.hasOwn(app.entries, route.entry)
    ? app.entries[route.entry]
    : undefined;
  const module = app.set.modules.find((m) =>
    m.screens.some((screen) => screen === entry?.address.screen),
  );
  if (module === undefined) {
    throw new Error(
      `ModulePassports: маршрут ${route.path} ведёт на вход ${route.entry}, которого нет у приложения ${app.name}`,
    );
  }
  const path = PagePath.parse(route.path);
  if (route.visible && path.names().length > 0) {
    throw new Error(
      `ModulePassports: пункт меню не собрать из адреса с параметром ${route.path}`,
    );
  }
  return { route, path, module };
};

/**
 * Паспорта модулей из описания — только модулям с экраном приложения
 * (`AppScreens`, D-UI-284), в порядке набора: адреса модуля — маршруты его
 * экранов, меню — видимые из них. Адрес, общий двум модулям, — ошибка сборки, бросок. Объект,
 * а не класс: преобразование без состояния (biome `noStaticOnlyClass`).
 * @see ./module-passports.test.ts
 */
export const ModulePassports = {
  of(
    app: AnyUiAppDef,
    routes: readonly PageRouteDef[],
  ): readonly ModulePassport[] {
    const claimed: Owned[] = [];
    for (const route of routes) {
      const next = owned(app, route);
      const twin = claimed.find(
        (other) =>
          other.module !== next.module && other.path.overlaps(next.path),
      );
      if (twin !== undefined) {
        throw new Error(
          `ModulePassports: адреса ${twin.route.path} модуля ${twin.module.name} и ${route.path} модуля ${next.module.name} пересекаются`,
        );
      }
      claimed.push(next);
    }
    const screens = new Set(AppScreens.of(app));
    const taken = app.set.modules.filter((module) =>
      module.screens.some((screen) => screens.has(screen)),
    );
    return taken.map((module) => {
      const own = claimed.filter((o) => o.module === module);
      return {
        contract: MODULE_CONTRACT,
        name: module.name,
        label: module.label ?? module.name,
        routes: own.map((o) => o.route.path),
        menu: own
          .filter((o) => o.route.visible)
          .map((o) => ({
            label: o.route.label ?? o.route.name,
            href: o.route.path,
          })),
      };
    });
  },
};
