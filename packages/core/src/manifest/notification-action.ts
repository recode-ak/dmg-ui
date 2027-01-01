import type { AnyErrorDef, AnyUseCaseDef } from 'dmg-core';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import type {
  NormalizedNotificationAction,
  NotificationActionSpec,
} from './notification-def.types';
import type { RepeatSpec } from './screen-def.types';

/**
 * Действие уведомления: подпись, command UC для человека, вход из payload
 * события, перехваченные отказы и ответ на успех. Узел графа под
 * уведомлением; имя — ключ в `actions` спеки (D-UI-147).
 */
export class NotificationAction<U extends AnyUseCaseDef = AnyUseCaseDef> {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly uc: U;
  readonly input: Readonly<Record<string, string>>;
  readonly catches: readonly AnyErrorDef[];
  readonly reply: string;
  /** Повтор безвреден (D-UI-292); у прочих — `undefined`. */
  readonly repeat: RepeatSpec | undefined;

  constructor(name: string, spec: NotificationActionSpec & { readonly uc: U }) {
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.uc = spec.uc;
    this.input = spec.input;
    this.catches = spec.catches ?? [];
    this.reply = spec.reply;
    this.repeat = spec.repeat;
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
      ...(this.repeat === undefined ? {} : { repeat: this.repeat }),
    };
  }

  /**
   * Вход UC из payload события по `input` (D-UI-147), сверенный со схемой
   * входа UC. Поля нет в payload или вход не по схеме — дефект манифеста или
   * события: бросок `CodeDefect`, текст из имён, значений в нём нет (ERR-07).
   * Возвращается собранный из payload JSON, а не выход схемы: запись живёт в
   * снимке беседы, а выход схемы может не пережить JSON.
   */
  inputFrom(notification: string, payload: unknown): Record<string, unknown> {
    const fields: Readonly<Record<string, unknown>> =
      typeof payload === 'object' && payload !== null
        ? Object.fromEntries(Object.entries(payload))
        : {};
    const input: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(this.input)) {
      if (!Object.hasOwn(fields, field)) {
        throw new CodeDefect(
          `Уведомление ${notification}: действие ${this.name} — поля ${field} нет в payload`,
        );
      }
      input[key] = fields[field];
    }
    const checked = new SchemaCheck(this.uc.input).run(input);
    if (!checked.ok) {
      const keys = [...new Set(checked.error.flatMap((i) => i.field ?? []))];
      throw new CodeDefect(
        `Уведомление ${notification}: действие ${this.name} — вход UC ${this.uc.name} не по схеме (поля: ${keys.join(', ')})`,
      );
    }
    return input;
  }
}
