import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import type { AppCodeLoaders } from './app-code-loaders';
import type { Refusal } from './outcome.types';
import type { UcPort } from './ports.types';
import type { UiObserver } from './ui-observer.types';

/**
 * Сборка исполнителя действий уведомления: набор, код уведомлений того же
 * набора (заметка действия — `NotificationCode.done`), порт UC сессии
 * личности, наблюдатель.
 */
export type NotificationActionsSpec = {
  readonly set: AnyUiSetDef;
  readonly codes: AppCodeLoaders;
  readonly ucs: UcPort;
  readonly observer: UiObserver;
};

/**
 * Нажатие действия: `id` узла уведомления, имя действия, вход и готовый
 * `reply` из записи канала (`DeliveredNotification.actions[i].reply`).
 */
export type NotificationPress = {
  readonly notification: string;
  readonly action: string;
  readonly input: unknown;
  /** Готовый ответ на успех (D-UI-175); у записи до `0.35.0` и без подстановки ключа нет. */
  readonly reply?: string;
};

/**
 * Итог нажатия: ответ на успех, отказ или «действия уже нет в наборе». У
 * успеха `reply` — короткий ответ на нажатие, `note` — текст заметки
 * действия, выбранной кодом уведомления; не выбрана — ключа нет.
 */
export type NotificationActionResult =
  | {
      readonly kind: 'done';
      readonly reply: string;
      readonly note?: string;
    }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  | { readonly kind: 'unknown' };
