import { DataPath } from './data-path';
import type {
  NormalizedNotificationAction,
  NotificationLinkSpec,
} from './notification-def.types';

/**
 * Действие-ссылка уведомления: подпись и путь адреса в `data` уведомления;
 * исполнения нет. Узел графа под уведомлением; имя — ключ в `actions` спеки.
 * От действия с UC отличается полем `link` (`'link' in action`).
 * @see D-UI-168
 */
export class NotificationLink {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  /** Путь через точку к строковому полю `data` уведомления. */
  readonly link: string;

  constructor(name: string, spec: NotificationLinkSpec) {
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.link = spec.link;
  }

  /**
   * Адрес по данным уведомления: непустая строка по пути, иначе (пустая
   * строка, `null`, не строка, нет поля) — `undefined`. Адрес здесь не
   * проверяется — его проверяет край канала.
   */
  filled(data: unknown): string | undefined {
    return DataPath.filled(data, this.link);
  }

  normalize(): NormalizedNotificationAction {
    return {
      name: this.name,
      label: this.label,
      description: this.description,
      link: this.link,
    };
  }
}
