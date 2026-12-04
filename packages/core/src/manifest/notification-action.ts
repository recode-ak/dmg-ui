import type { AnyErrorDef, AnyUseCaseDef } from 'dmg-core';
import type {
  NormalizedNotificationAction,
  NotificationActionSpec,
} from './notification-def.types';

/**
 * Действие уведомления: подпись, command UC для человека, вход из payload
 * события, перехваченные отказы и ответ на успех. Узел графа под
 * уведомлением; имя — ключ в `actions` спеки (D-UI-147).
 */
export class NotificationAction {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly uc: AnyUseCaseDef;
  readonly input: Readonly<Record<string, string>>;
  readonly catches: readonly AnyErrorDef[];
  readonly reply: string;

  constructor(name: string, spec: NotificationActionSpec) {
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.uc = spec.uc;
    this.input = spec.input;
    this.catches = spec.catches ?? [];
    this.reply = spec.reply;
  }

  normalize(): NormalizedNotificationAction {
    return {
      name: this.name,
      label: this.label,
      description: this.description,
      uc: this.uc.name,
      input: this.input,
      catches: this.catches.map((error) => error.code),
      reply: this.reply,
    };
  }
}
