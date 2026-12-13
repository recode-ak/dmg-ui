import type { Address } from '../address/address';
import type { NotificationAction } from '../manifest/notification-action';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { NotificationOutlink } from './notification-targets.types';

/**
 * Цели нажатия уведомления по Def — одно место для уведомителя (`UiNotifier`) и
 * превью примера (`ScreenPreview`): адреса действий-ссылок по данным
 * (D-UI-168) и сверка переходов кода с `links()` Def.
 */
export class NotificationTargets {
  /** Адреса действий-ссылок по данным получателя в порядке Def; пустые опускаются. */
  static outlinks(
    def: AnyNotificationDef,
    data: unknown,
  ): readonly NotificationOutlink[] {
    return Object.values(def.actions).flatMap((action) => {
      if (!('link' in action)) return [];
      const link = action.filled(data);
      return link === undefined ? [] : [{ name: action.name, link }];
    });
  }

  /** Действия с UC (не ссылки) в порядке Def. */
  static ucActions(def: AnyNotificationDef): readonly NotificationAction[] {
    return Object.values(def.actions).flatMap((action) =>
      'link' in action ? [] : [action],
    );
  }

  /** Имена действий с UC (не ссылок) в порядке Def. */
  static actions(def: AnyNotificationDef): readonly string[] {
    return NotificationTargets.ucActions(def).map((action) => action.name);
  }

  /** Переходы кода (`links`); экран вне `links()` Def — бросок `CodeDefect`. */
  static links(
    def: AnyNotificationDef,
    links: readonly Address[],
  ): readonly Address[] {
    const allowed = def.links();
    for (const link of links) {
      if (!allowed.includes(link.screen)) {
        throw new CodeDefect(
          `Уведомление ${def.name}: ссылка на экран ${link.screen.name} вне links()`,
        );
      }
    }
    return links;
  }
}
