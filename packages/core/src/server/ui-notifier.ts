import {
  type Caller,
  CoreErrors,
  type DomainError,
  err,
  type Identified,
  ok,
  type Result,
  SystemCaller,
} from 'dmg-core';
import { EventSubscriber } from 'dmg-core/app';
import { AddressCodec } from '../address/address-codec';
import { UiIds } from '../address/ui-ids';
import { DefText } from '../manifest/def-text';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { DeclaredReads } from '../runtime/declared-reads';
import type { NotificationCode } from '../runtime/notification-code';
import { NotificationTargets } from '../runtime/notification-targets';
import { PlugsPorts } from '../runtime/plugs-port';
import type { UcPort } from '../runtime/ports.types';
import { UcCalls } from '../runtime/uc-calls';
import { SchemaCheck } from '../schema/schema-check';
import type { Place } from '../screen/action-context.types';
import { CodeDefect } from '../screen/code-defect';
import { PlugRefused } from '../screen/plug-refused';
import { RecipientList } from './recipient-list';
import type {
  DeliveredNotification,
  DeliveryOutcome,
  NotificationActionInput,
  NotificationOutlink,
  PlaceRecipient,
  UiNotifierSpec,
} from './server.types';
import { ServerCalls } from './server-calls';
import { UcRoutes } from './uc-routes';
import type { NotifyEvent } from './ui-notifier.types';

/** Данные уведомления, прочитанные один раз на все места-адресаты. */
type PlaceData = { readonly data: unknown };

/** Код уведомления с его данными: общий результат чтения человека и места. */
type LoadedNotification = {
  readonly code: NotificationCode<AnyNotificationDef>;
  readonly data: unknown;
};

/** Код уведомления ответил «не нужно» (D-UI-235) — в отличие от отказа и дефекта, где значения нет. */
const SKIPPED = 'skipped';

/** Сколько получателей одного события идут одновременно. */
const MAX_PARALLEL_RECIPIENTS = 4;

/**
 * Уведомления одного приложения UI: подписка на события его уведомлений,
 * на каждого получателя — данные от его имени со следом события (и показы
 * вкладов мест уведомления — без вариантов), ссылки только из `links()`,
 * доставка каналу. Получатель-место (D-UI-143) читает
 * данные от `SystemCaller` приложения, а не от человека, и уходит в порт
 * `places` без ссылок. Получатели одного события идут одновременно, не больше
 * `MAX_PARALLEL_RECIPIENTS`, и начинают в порядке списка; порядок записей
 * наблюдателя держится только у одного получателя. Места — по очереди.
 * «Не нужно» от кода (D-UI-235) — только запись `skipped`: получателю — своя,
 * местам — одна на событие. В записях наблюдателя значений нет; в лог payload не
 * идёт, но `logger.error` несёт `message` чужого броска (как подписка
 * событий платформы).
 */
export class UiNotifier<U extends Identified> {
  private readonly spec: UiNotifierSpec<U>;
  private readonly name: string;
  private readonly ids: UiIds;
  private readonly codec: AddressCodec;
  private readonly calls: ServerCalls<U>;
  private readonly ucCalls: UcCalls;
  private readonly recipients: RecipientList<U>;
  private readonly subscriber: EventSubscriber;
  /** Отписка действующего запуска; `undefined` — не запущен. */
  private running: (() => void) | undefined;

  /**
   * Сборка кода не этого приложения (другого, набора) или уведомление в
   * место без порта мест — бросок.
   */
  constructor(spec: UiNotifierSpec<U>) {
    const { app, codes, context, dispatch } = spec;
    if (codes.app !== app) {
      throw new Error(
        `UiNotifier: загрузчики кода ${codes.scopeName()}, а уведомления — приложения ${app.name}`,
      );
    }
    this.spec = spec;
    this.name = `ui:${app.set.name}`;
    this.ids = new UiIds(app.set);
    this.codec = new AddressCodec(app.set);
    const routes = UcRoutes.forNotifications({ set: app.set });
    this.calls = new ServerCalls({
      routes,
      dispatch,
      logger: context.logger,
      source: this.name,
    });
    this.ucCalls = new UcCalls(app.set);
    this.recipients = new RecipientList({
      set: app.set,
      dispatch,
      logger: context.logger,
      source: this.name,
    });
    this.subscriber = new EventSubscriber(context, this.name);
    const place = app.notifications.find(
      (def) => def.recipients.from === 'place',
    );
    if (place !== undefined && spec.places === undefined) {
      throw new Error(
        `UiNotifier: уведомление ${place.name} — в место, а порта мест нет`,
      );
    }
  }

  /**
   * Подписывает уведомления приложения; возвращает отписку. Повторный запуск
   * без остановки — бросок (иначе доставка удвоится).
   */
  start(): () => void {
    if (this.running !== undefined) {
      throw new Error(
        `UiNotifier: приложение ${this.spec.app.name} уже запущено`,
      );
    }
    const offs = this.spec.app.notifications.map((def) =>
      this.subscriber.on(def.event, (envelope, trace) =>
        this.notify({
          def,
          node: this.ids.notification(def),
          envelope,
          trace,
          json: trace.toJSON(),
        }),
      ),
    );
    const stop = () => {
      if (this.running !== stop) return;
      for (const off of offs) off();
      this.running = undefined;
    };
    this.running = stop;
    return stop;
  }

  private async notify(event: NotifyEvent): Promise<void> {
    if (event.def.recipients.from === 'place') {
      await this.notifyPlace(event);
      return;
    }
    // Вход действий — один на событие: дефект даёт одну запись `defect`, а не
    // по записи и чтению на получателя.
    const actions = await this.guard(event, async () =>
      ok(UiNotifier.actionInputs(event)),
    );
    if (actions === undefined) return;
    const recipients = await this.recipientsOf(event);
    if (recipients === undefined) return;
    // Общий итератор: освободившийся берёт следующего по списку.
    const queue = recipients.values();
    const worker = async () => {
      for (const recipient of queue) {
        // Свои сбои получатель пишет сам; сюда долетает бросок наблюдателя.
        try {
          await this.notifyRecipient(event, actions, recipient);
        } catch (error) {
          const cause = error instanceof Error ? error.message : String(error);
          this.logError(event, 'сбой уведомления получателя', cause);
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(MAX_PARALLEL_RECIPIENTS, recipients.length) },
        worker,
      ),
    );
  }

  /** Уведомление одному получателю: место, данные, доставка. */
  private async notifyRecipient(
    event: NotifyEvent,
    actions: readonly NotificationActionInput[],
    recipient: string,
  ): Promise<void> {
    const place = await this.backend(
      event,
      'сбой порта места получателя',
      'порт места',
      async () => ok(await this.spec.people.place(recipient, event.trace)),
    );
    if (place === undefined) return;
    const built = await this.guard(event, () =>
      this.build(event, recipient, actions, place),
    );
    if (built === SKIPPED) {
      this.skipped(event, { recipient });
    } else if (built !== undefined) await this.deliver(event, built);
  }

  /** Уведомление в место: данные от системы, по доставке на каждое место. */
  private async notifyPlace(event: NotifyEvent): Promise<void> {
    const places = await this.placesOf(event);
    if (places === undefined || places.length === 0) return;
    const built = await this.guard(event, () => this.buildPlace(event));
    if (built === undefined) return;
    if (built === SKIPPED) {
      this.skipped(event, { to: 'place' });
      return;
    }
    for (const place of places) await this.deliverPlace(event, built, place);
  }

  /** Сбой бэкенда UC получателей — не дефект кода: `error` без `message` броска и `refused`. */
  private async recipientsOf(
    event: NotifyEvent,
  ): Promise<readonly string[] | undefined> {
    return this.backend(
      event,
      'сбой UC получателей уведомления',
      'UC получателей',
      () => this.recipients.of(event.def, event.envelope.payload, event.trace),
    );
  }

  /** То же для мест: строки `{ community, topic }` из выхода query. */
  private async placesOf(
    event: NotifyEvent,
  ): Promise<readonly PlaceRecipient[] | undefined> {
    return this.backend(
      event,
      'сбой UC получателей уведомления',
      'UC получателей',
      () =>
        this.recipients.placesOf(
          event.def,
          event.envelope.payload,
          event.trace,
        ),
    );
  }

  /**
   * Вызов бэкенда — UC получателей или порта места получателя (`source` —
   * для безопасного текста броска): бросок — не дефект кода уведомления, а
   * `error` с текстом `text` и `refused`; отказ — `warn` и `refused`.
   */
  private async backend<T>(
    event: NotifyEvent,
    text: string,
    source: string,
    run: () => Promise<Result<T, DomainError>>,
  ): Promise<T | undefined> {
    try {
      return this.accepted(event, await run());
    } catch (error) {
      this.logError(event, text, CodeDefect.textOf(error, source));
      const { code } = CoreErrors.SERVER_INTERNAL.make();
      this.spec.observer.record({
        kind: 'refused',
        node: event.node,
        trace: event.json,
        code,
        caught: false,
      });
      return undefined;
    }
  }

  /**
   * Уведомление получателю: вызывающий, данные по схеме, ссылки, вход
   * действий, адреса действий-ссылок по данным (D-UI-168). Отказ — `err`; дефект кода — бросок (`CodeDefect` с текстом из
   * имён).
   */
  private async build(
    event: NotifyEvent,
    recipient: string,
    actions: readonly NotificationActionInput[],
    place: Place,
  ): Promise<Result<DeliveredNotification | typeof SKIPPED, DomainError>> {
    const { def, node, envelope, json } = event;
    // Внутренний путь: причина вызова — `eventId` события, след — его
    // настоящий след, а не собранный по причине.
    const loaded = await this.loaded(
      event,
      () => this.spec.callers.resolve(recipient, event.trace),
      place,
    );
    if (!loaded.ok) return loaded;
    if (loaded.value === SKIPPED) return ok(SKIPPED);
    const links = NotificationTargets.links(
      def,
      loaded.value.code.links?.(loaded.value.data, envelope.payload) ?? [],
    );
    const outlinks = NotificationTargets.outlinks(def, loaded.value.data);
    return ok({
      notification: node,
      recipient,
      data: loaded.value.data,
      links: links.map((link) => this.codec.encode(link)),
      actions: UiNotifier.replied(def, actions, loaded.value.data),
      ...(outlinks.length === 0 ? {} : { outlinks }),
      cause: { event: envelope.name, eventId: envelope.eventId },
      trace: json,
    });
  }

  /** Вход каждого действия с UC события; дефект — бросок `CodeDefect`. */
  private static actionInputs(
    event: NotifyEvent,
  ): readonly NotificationActionInput[] {
    const { def, envelope } = event;
    return NotificationTargets.ucActions(def).map((action) => ({
      name: action.name,
      input: action.inputFrom(def.name, envelope.payload),
    }));
  }

  /**
   * Ответы действий по данным получателя (D-UI-175): `reply` Def с
   * подстановкой заполняется, без подстановки ключа нет.
   */
  private static replied(
    def: AnyNotificationDef,
    actions: readonly NotificationActionInput[],
    data: unknown,
  ): readonly NotificationActionInput[] {
    return actions.map((entry) => {
      const action = Object.hasOwn(def.actions, entry.name)
        ? def.actions[entry.name]
        : undefined;
      if (action === undefined || 'link' in action) return entry;
      return DefText.slots(action.reply).length === 0
        ? entry
        : { ...entry, reply: DefText.fill(action.reply, data) };
    });
  }

  /**
   * Данные уведомления в место: читаются от `SystemCaller` приложения, ссылок
   * нет (UI-41). Отказ чтения — `err`; данные не по схеме — дефект кода.
   */
  private async buildPlace(
    event: NotifyEvent,
  ): Promise<Result<PlaceData | typeof SKIPPED, DomainError>> {
    const caller = this.placeCaller(event.def);
    const loaded = await this.loaded(event, async () => ok(caller));
    if (!loaded.ok) return loaded;
    if (loaded.value === SKIPPED) return ok(SKIPPED);
    return ok({ data: loaded.value.data });
  }

  /** Вызывающий-место: система от имени приложения UI, своего `uuid` нет. */
  private placeCaller(def: AnyNotificationDef): Caller<U> {
    return new SystemCaller<U>({
      kind: 'app',
      module: this.spec.app.set.name,
      name: this.ids.notification(def),
    });
  }

  /**
   * Код уведомления и его данные по схеме: общий путь человека и места.
   * Внутренний путь чтения: след — настоящий след события, а не собранный
   * по причине. `place` — место человека-получателя; у места его нет (R-69).
   */
  private async loaded(
    { def, envelope, trace, json }: NotifyEvent,
    resolve: () => Promise<Result<Caller<U>, DomainError>>,
    place?: Place,
  ): Promise<Result<LoadedNotification | typeof SKIPPED, DomainError>> {
    const code = await this.spec.codes.notification(def);
    const ucs: UcPort = {
      // Вызовы уведомления зовёт код приложения, а не посторонний: каждый
      // отказ — в лог.
      call: (call) =>
        this.calls.call(call, {
          trace: () => trace,
          resolve,
          warns: () => true,
        }),
    };
    const io = { calls: this.ucCalls, ucs, trace: json };
    const { read } = new DeclaredReads({
      owner: `Уведомление ${def.name}`,
      reads: def.reads,
      ...io,
    });
    const units = await Promise.all(
      this.spec.app.set.plugsOf(def).map((plug) => this.spec.codes.plug(plug)),
    );
    const plugs = PlugsPorts.of(
      {
        owner: `Уведомление ${def.name}`,
        where: 'на уведомлении',
        sockets: def.sockets,
      },
      units,
      (unit, given) => unit.notice(given, io, place),
    );
    // Место есть ровно у уведомления человеку, как требует
    // `NotificationPlaceOf` его Def; у стёртого Def оно необязательно.
    const result = await code.load({
      payload: envelope.payload,
      read,
      plugs,
      ...(place === undefined ? {} : { place }),
    });
    if (!result.ok) return result;
    // До сверки схемой: «не нужно» — не данные, `null` — данные (D-UI-235).
    if (result.value === undefined) return ok(SKIPPED);
    const data = new SchemaCheck(def.data).run(result.value);
    if (!data.ok) {
      const fields = [...new Set(data.error.flatMap((i) => i.field ?? []))];
      throw new CodeDefect(
        `Уведомление ${def.name}: данные не по схеме (поля: ${fields.join(', ')})`,
      );
    }
    return ok({ code, data: data.value });
  }

  /** «Не нужно» (D-UI-235): только запись наблюдателя, лога нет. */
  private skipped(
    event: NotifyEvent,
    target: { readonly recipient: string } | { readonly to: 'place' },
  ): void {
    this.spec.observer.record({
      kind: 'skipped',
      node: event.node,
      trace: event.json,
      ...target,
      eventId: event.envelope.eventId,
    });
  }

  /**
   * Доставка каналу (D-UI-211): `delivered` или `void` — запись `notified`;
   * повтор, недоставка и бросок — `undelivered`; бросок — ещё `logger.error`
   * с `message` броска канала.
   */
  private async deliver(
    event: NotifyEvent,
    notification: DeliveredNotification,
  ): Promise<void> {
    const { recipient } = notification;
    const base = {
      node: event.node,
      trace: event.json,
      recipient,
      eventId: event.envelope.eventId,
    };
    let outcome: DeliveryOutcome;
    try {
      const result = await this.spec.delivery.deliver(notification);
      // Порт без исхода (`void`) — как `delivered`.
      outcome = typeof result === 'string' ? result : 'delivered';
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      this.logError(event, 'доставка уведомления не удалась', cause);
      outcome = 'undelivered';
    }
    if (outcome === 'delivered') {
      this.spec.observer.record({ kind: 'notified', ...base });
      return;
    }
    this.spec.observer.record({
      kind: 'undelivered',
      ...base,
      repeat: outcome === 'repeat',
    });
  }

  /**
   * Доставка месту с исходом по D-UI-211: `notified` — только о дошедшем,
   * повтор, недоставка и бросок — `undelivered`. Адреса в записи нет (ERR-07),
   * в записи — вид адресата. Сбой одного места не обрывает остальные.
   */
  private async deliverPlace(
    event: NotifyEvent,
    built: PlaceData,
    place: PlaceRecipient,
  ): Promise<void> {
    const delivery = this.spec.places;
    // Конструктор уже бросил бы: порт есть у любого приложения с местами.
    if (delivery === undefined) return;
    const base = {
      node: event.node,
      trace: event.json,
      to: 'place' as const,
      eventId: event.envelope.eventId,
    };
    let outcome: DeliveryOutcome;
    try {
      const result = await delivery.deliver({
        notification: event.node,
        community: place.community,
        topic: place.topic,
        data: built.data,
        cause: { event: event.envelope.name, eventId: event.envelope.eventId },
        trace: event.json,
      });
      // Порт без исхода (`void`) — как `delivered`.
      outcome = typeof result === 'string' ? result : 'delivered';
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      this.logError(event, 'доставка уведомления в место не удалась', cause);
      outcome = 'undelivered';
    }
    if (outcome === 'delivered') {
      this.spec.observer.record({ kind: 'notified', ...base });
      return;
    }
    this.spec.observer.record({
      kind: 'undelivered',
      ...base,
      repeat: outcome === 'repeat',
    });
  }

  /**
   * Бросок — запись `defect` с безопасным текстом и `logger.error`; отказ
   * вклада, который код уведомления не поймал (`PlugRefused`), — отказ.
   */
  private async guard<T>(
    event: NotifyEvent,
    run: () => Promise<Result<T, DomainError>>,
  ): Promise<T | undefined> {
    try {
      return this.accepted(event, await run());
    } catch (error) {
      if (error instanceof PlugRefused) {
        return this.accepted<T>(event, err(error.error), error.plug);
      }
      const text = CodeDefect.textOf(error, `уведомление ${event.def.name}`);
      this.spec.observer.record({
        kind: 'defect',
        node: event.node,
        trace: event.json,
        text,
      });
      this.logError(event, 'дефект кода уведомления', text);
      return undefined;
    }
  }

  /**
   * Отказ — запись `refused` и `logger.warn` с кодом; `plug` — имя вклада,
   * чьё чтение отказало (D-UI-247).
   */
  private accepted<T>(
    event: NotifyEvent,
    result: Result<T, DomainError>,
    plug?: string,
  ): T | undefined {
    if (result.ok) return result.value;
    const { code } = result.error;
    const source = plug === undefined ? {} : { plug };
    const { node, json, envelope } = event;
    this.spec.observer.record({
      kind: 'refused',
      node,
      trace: json,
      code,
      caught: false,
      ...source,
    });
    this.spec.context.logger.warn(this.name, 'отказ уведомления', {
      notification: node,
      eventId: envelope.eventId,
      code,
      ...source,
    });
    return undefined;
  }

  /**
   * Лог сбоя: узел и событие без payload. `cause` — безопасный текст
   * (`CodeDefect.textOf`); `message` броска как есть — только у доставки канала.
   */
  private logError(event: NotifyEvent, text: string, cause: string): void {
    const { node, envelope } = event;
    this.spec.context.logger.error(this.name, text, {
      notification: node,
      event: envelope.name,
      eventId: envelope.eventId,
      error: cause,
    });
  }
}
