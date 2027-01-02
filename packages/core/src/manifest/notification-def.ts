import { Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import type * as v from 'valibot';
import { DataPath } from './data-path';
import { DeclaredNote } from './declared-note';
import { NotificationAction } from './notification-action';
import type {
  NormalizedNotification,
  NormalizedRecipients,
  NotificationActionSpec,
  NotificationDefActions,
  NotificationExampleSpec,
  NotificationLinkSpec,
  NotificationNotes,
  NotificationScreenLinkSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';
import { NotificationLink } from './notification-link';
import { NotificationNote } from './notification-note';
import type { AnyScreenDef } from './screen-def.types';
import { SocketAt } from './socket-at';
import type { SocketAtSpec } from './socket-def.types';

export type {
  AnyNotificationDef,
  NormalizedNotification,
  NormalizedNotificationAction,
  NormalizedRecipients,
  NotificationActionOf,
  NotificationActionSpec,
  NotificationDefActions,
  NotificationExampleSpec,
  NotificationLinkSpec,
  NotificationNotes,
  NotificationScreenLinkSpec,
  NotificationSpec,
  RecipientsSpec,
} from './notification-def.types';

/** Ключи спеки, несовместимые со ссылкой: у ссылки нет исполнения (D-UI-168). */
const NOT_WITH_LINK = ['uc', 'input', 'catches', 'reply', 'repeat'] as const;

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
  /** Получатели спеки: по `from` код уведомления видит место получателя (R-69). */
  readonly recipients: S['recipients'];
  /** Кому — словами (`audience` спеки). */
  readonly audience: NotificationSpec['audience'];
  readonly reads: S['reads'];
  readonly data: S['data'];
  readonly examples: Readonly<Record<string, NotificationExampleSpec>>;
  /** Экраны ссылок уведомления по порядку спеки — со своей подписью и без. */
  readonly links: () => readonly AnyScreenDef[];
  private readonly linkSpecs: () => readonly (
    | AnyScreenDef
    | NotificationScreenLinkSpec
  )[];
  /**
   * Действия уведомления по имени: с UC или ссылки (D-UI-168, различаются
   * полем `link`); без `actions` в спеке — пусто.
   */
  readonly actions: NotificationDefActions<S>;
  /** Места вкладов других модулей; без `sockets` в спеке — пусто. */
  readonly sockets: readonly SocketAtSpec[];
  /** Заметки действий по имени; без `notes` в спеке — пусто. */
  readonly notes: NotificationNotes<S>;

  constructor(spec: S) {
    super(spec);
    this.event = spec.event;
    this.recipients = spec.recipients;
    this.audience = NotificationDef.checkedAudience(spec.name, spec.audience);
    this.reads = spec.reads;
    this.data = spec.data;
    this.examples = spec.examples ?? {};
    this.linkSpecs = spec.links ?? (() => []);
    this.links = () => this.linkSpecs().map(NotificationDef.screenOf);
    // Ключи и типы групп задаёт поле класса: сборка через
    // `Object.fromEntries` в mapped type не выражается без утверждения.
    this.actions = Object.fromEntries(
      Object.entries(spec.actions ?? {}).map(([name, action]) => [
        name,
        NotificationDef.action(spec.name, name, action),
      ]),
    ) as NotificationDefActions<S>;
    this.sockets = SocketAt.checked(spec.sockets, `Уведомление ${spec.name}`);
    this.notes = Object.fromEntries(
      Object.entries(spec.notes ?? {}).map(([name, note]) => [
        name,
        new NotificationNote(this, name, note),
      ]),
    ) as NotificationNotes<S>;
  }

  static define<const S extends NotificationSpec>(spec: S): NotificationDef<S> {
    return new NotificationDef<S>(spec);
  }

  /**
   * Подпись ссылки на экран `screen`: своя подпись из `links`, иначе `label`
   * экрана; экрана нет в `links` — `undefined`. Экран в `links` дважды —
   * подпись первого.
   */
  linkLabel(screen: AnyScreenDef): string | undefined {
    // У экрана и у ссылки со своей подписью поле одно — `label`.
    return this.linkSpecs().find(
      (link) => NotificationDef.screenOf(link) === screen,
    )?.label;
  }

  /**
   * Ссылки со своей подписью по порядку `links`, экран — по первому
   * вхождению (как у `linkLabel`): экран, указанный раньше без подписи, сюда
   * не входит. Одно определение «своей подписи» для нормализации и графа.
   */
  labelledLinks(): readonly NotificationScreenLinkSpec[] {
    const first = new Map<
      AnyScreenDef,
      AnyScreenDef | NotificationScreenLinkSpec
    >();
    for (const link of this.linkSpecs()) {
      const screen = NotificationDef.screenOf(link);
      if (!first.has(screen)) first.set(screen, link);
    }
    return [...first.values()].flatMap((link) => ('dmg' in link ? [] : [link]));
  }

  override schemas(): DefSchemas {
    const out: (readonly [string, v.GenericSchema])[] = [['data', this.data]];
    for (const n of Object.values<NotificationNote>(this.notes)) {
      if (n.data !== undefined) out.push([`note.${n.name}.data`, n.data]);
    }
    return out;
  }

  normalize(): NormalizedNotification {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      event: this.event.name,
      recipients: NotificationDef.normalizedRecipients(this.recipients),
      ...(this.audience === undefined ? {} : { audience: [...this.audience] }),
      reads: this.reads.map((uc) => uc.name),
      data: toJsonSchema(this.data),
      links: this.links().map((s) => s.name),
      ...this.normalizedLinkLabels(),
      actions: Object.values<NotificationAction | NotificationLink>(
        this.actions,
      ).map((action) => action.normalize()),
      ...SocketAt.normalized(this.sockets),
      ...DeclaredNote.normalized(this.notes),
      examples: Object.keys(this.examples),
    };
  }

  /** `audience` спеки; пустая строка или повтор — бросок с именем уведомления. */
  private static checkedAudience(
    notification: string,
    audience: NotificationSpec['audience'],
  ): NotificationSpec['audience'] {
    const seen = new Set<string>();
    for (const text of audience ?? []) {
      const who = text.trim();
      if (who === '') {
        throw new Error(
          `Уведомление ${notification}: в audience пустая строка`,
        );
      }
      if (seen.has(who)) {
        throw new Error(
          `Уведомление ${notification}: в audience «${who}» дважды`,
        );
      }
      seen.add(who);
    }
    return audience;
  }

  /** Свои подписи в нормализованной форме — имя экрана → подпись; нет своих — ключа нет. */
  private normalizedLinkLabels(): {
    readonly linkLabels?: Readonly<Record<string, string>>;
  } {
    const own = this.labelledLinks();
    return own.length === 0
      ? {}
      : {
          linkLabels: Object.fromEntries(
            own.map(({ screen, label }) => [screen.name, label]),
          ),
        };
  }

  /** Экран элемента `links`: экран как есть или экран ссылки со своей подписью. */
  private static screenOf(
    link: AnyScreenDef | NotificationScreenLinkSpec,
  ): AnyScreenDef {
    return 'dmg' in link ? link : link.screen;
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
