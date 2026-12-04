import { type AnyEventDef, Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import { NotificationAction } from './notification-action';
import type {
  NormalizedNotification,
  NormalizedRecipients,
  NotificationExampleSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';
import type { AnyScreenDef } from './screen-def.types';

export type {
  AnyNotificationDef,
  NormalizedNotification,
  NormalizedNotificationAction,
  NormalizedRecipients,
  NotificationActionSpec,
  NotificationExampleSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';

/**
 * Манифест уведомления: кому и что сообщить по доменному событию. Данные
 * читаются от имени получателя.
 */
export class NotificationDef<
  const S extends NotificationSpec = NotificationSpec,
> extends Def<S['name']> {
  readonly dmg = 'notification';
  readonly event: AnyEventDef;
  readonly recipients: RecipientsSpec;
  readonly reads: S['reads'];
  readonly data: S['data'];
  readonly examples: Readonly<Record<string, NotificationExampleSpec>>;
  readonly links: () => readonly AnyScreenDef[];
  /** Действия уведомления по имени; без `actions` в спеке — пусто. */
  readonly actions: Readonly<Record<string, NotificationAction>>;

  constructor(spec: S) {
    super(spec);
    this.event = spec.event;
    this.recipients = spec.recipients;
    this.reads = spec.reads;
    this.data = spec.data;
    this.examples = spec.examples ?? {};
    this.links = spec.links ?? (() => []);
    this.actions = Object.fromEntries(
      Object.entries(spec.actions ?? {}).map(([name, action]) => [
        name,
        new NotificationAction(name, action),
      ]),
    );
  }

  static define<const S extends NotificationSpec>(spec: S): NotificationDef<S> {
    return new NotificationDef<S>(spec);
  }

  override schemas(): DefSchemas {
    return [['data', this.data]];
  }

  normalize(): NormalizedNotification {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      event: this.event.name,
      recipients: NotificationDef.normalizedRecipients(this.recipients),
      reads: this.reads.map((uc) => uc.name),
      data: toJsonSchema(this.data),
      links: this.links().map((s) => s.name),
      actions: Object.values(this.actions).map((action) => action.normalize()),
      examples: Object.keys(this.examples),
    };
  }

  /**
   * Нормализация получателей: у вариантов с UC он входит именем. Ветка
   * `payload` — без UC, поэтому её форма совпадает с нормализованной.
   */
  private static normalizedRecipients(
    recipients: RecipientsSpec,
  ): NormalizedRecipients {
    switch (recipients.from) {
      case 'payload':
        return recipients;
      case 'query':
      case 'place':
        return { ...recipients, uc: recipients.uc.name };
      default:
        return NotificationDef.unknownRecipients(recipients);
    }
  }

  /** Вид получателей, которого общая часть ещё не знает (ERR-06). */
  private static unknownRecipients(recipients: never): never {
    throw new Error(
      `NotificationDef: неизвестный вид получателей ${String((recipients as { from?: unknown }).from)}`,
    );
  }
}
