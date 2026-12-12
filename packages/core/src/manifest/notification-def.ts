import { Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import { DataPath } from './data-path';
import { NotificationAction } from './notification-action';
import type {
  NormalizedNotification,
  NormalizedRecipients,
  NotificationActionSpec,
  NotificationExampleSpec,
  NotificationLinkSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';
import { NotificationLink } from './notification-link';
import type { AnyScreenDef } from './screen-def.types';

export type {
  AnyNotificationDef,
  NormalizedNotification,
  NormalizedNotificationAction,
  NormalizedRecipients,
  NotificationActionSpec,
  NotificationExampleSpec,
  NotificationLinkSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';

/** Ключи спеки, несовместимые со ссылкой: у ссылки нет исполнения (D-UI-168). */
const NOT_WITH_LINK = ['uc', 'input', 'catches', 'reply'] as const;

/**
 * Манифест уведомления: кому и что сообщить по доменному событию. Данные
 * читаются от имени получателя.
 */
export class NotificationDef<
  const S extends NotificationSpec = NotificationSpec,
> extends Def<S['name']> {
  readonly dmg = 'notification';
  /** Событие спеки: из его схемы — тип payload у кода уведомления. */
  readonly event: S['event'];
  readonly recipients: RecipientsSpec;
  readonly reads: S['reads'];
  readonly data: S['data'];
  readonly examples: Readonly<Record<string, NotificationExampleSpec>>;
  readonly links: () => readonly AnyScreenDef[];
  /**
   * Действия уведомления по имени: с UC или ссылки (D-UI-168, различаются
   * полем `link`); без `actions` в спеке — пусто.
   */
  readonly actions: Readonly<
    Record<string, NotificationAction | NotificationLink>
  >;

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
        NotificationDef.action(spec.name, name, action),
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
   * Действие по спеке: с `link` — ссылка, вместе с исполнением (`uc`,
   * `input`, `catches`, `reply`) или с путём пустым либо с пустым шагом —
   * бросок с именами уведомления и действия.
   */
  private static action(
    notification: string,
    name: string,
    spec: NotificationActionSpec | NotificationLinkSpec,
  ): NotificationAction | NotificationLink {
    if (spec.link === undefined) return new NotificationAction(name, spec);
    const extra = NOT_WITH_LINK.find((key) => spec[key] !== undefined);
    if (extra !== undefined) {
      throw new Error(
        `Уведомление ${notification}, действие ${name}: link и ${extra} вместе — ссылка ведёт наружу и не исполняется`,
      );
    }
    if (DataPath.malformed(spec.link)) {
      throw new Error(
        `Уведомление ${notification}, действие ${name}: путь link «${spec.link}» пустой или с пустым шагом`,
      );
    }
    return new NotificationLink(name, spec);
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
