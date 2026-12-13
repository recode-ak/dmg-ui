import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { NotificationCode } from './notification-code';
import type { PlugUnit } from './plug-unit';
import type { AnyScreenUnit, UnitBinding } from './screen-unit.types';

/**
 * Что грузит загрузчик: юнит экрана (без связи со сборкой или с ней), код
 * уведомления или юнит вклада.
 */
export type CodeTarget =
  | {
      readonly kind: 'screen';
      readonly def: AnyScreenDef;
      readonly make: (binding?: UnitBinding) => Promise<AnyScreenUnit>;
    }
  | {
      readonly kind: 'plug';
      readonly def: AnyPlugDef;
      readonly make: () => Promise<PlugUnit>;
    }
  | {
      readonly kind: 'notification';
      readonly def: AnyNotificationDef;
      readonly make: () => Promise<NotificationCode<AnyNotificationDef>>;
    };
