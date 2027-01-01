import { AppScreens } from '../manifest/app-screens';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { AnyUiAppDef } from '../manifest/ui-app-def.types';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';

/**
 * Что открыто сессии сервера (D-UI-284) — одно на вызовы (`UcRoutes`) и
 * подписки (`UiSession`). С приложением — его экраны (`AppScreens`), вклады
 * их мест и его уведомления; без приложения — весь набор.
 */
export class SessionReach {
  private constructor(
    /** Экраны, чьи операции зовёт сессия. */
    readonly screens: ReadonlySet<AnyScreenDef>,
    /** Уведомления, чьи действия зовёт сессия. */
    readonly notifications: readonly AnyNotificationDef[],
    /** Вклады, на которые можно подписаться; без приложения — любой набора. */
    private readonly plugs: ReadonlySet<AnyPlugDef> | undefined,
  ) {}

  /** Приложение другого набора — ошибка сборки, бросок. */
  static of(set: AnyUiSetDef, app?: AnyUiAppDef): SessionReach {
    if (app === undefined) {
      return new SessionReach(
        new Set(set.modules.flatMap((module) => module.screens)),
        set.modules.flatMap((module) => module.notifications),
        undefined,
      );
    }
    if (app.set !== set) {
      throw new Error(
        `SessionReach: приложение ${app.name} другого набора — ${app.set.name}, а не ${set.name}`,
      );
    }
    const screens = AppScreens.of(app);
    return new SessionReach(
      new Set(screens),
      app.notifications,
      new Set(screens.flatMap((screen) => set.plugsOf(screen))),
    );
  }

  hasPlug(plug: AnyPlugDef): boolean {
    return this.plugs?.has(plug) ?? true;
  }
}
