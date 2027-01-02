import { err, type Identified, ok, type Result, Trace } from 'dmg-core';
import type { ViewContext } from 'dmg-ui';
import {
  type CallerContext,
  type CallerSource,
  RenderContexts,
} from 'dmg-ui/server';
import * as v from 'valibot';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageId } from '../wire/page-messages';
import type { HelloContext } from '../wire/page-messages.types';
import type { PageServerPort, ServerLink } from '../wire/page-wire.types';
import { PageConnection } from './page-connection';
import { PageDelivery } from './page-delivery';
import { PageOutbox } from './page-outbox';
import {
  CALL_LIMIT,
  CONNECTION_LIMIT,
  GUEST_LIMIT,
  HOST_LOGS,
} from './page-server.const';
import type {
  PageContextMark,
  PageHostSpec,
  PageRenewal,
} from './page-server.types';

export type { PageHostSpec, PageLogger } from './page-server.types';

/**
 * Серверная половина страничного канала с личностью по токену и местом того,
 * кто работает (D-UI-41, D-UI-72). Держит `UiServer`, экранов не исполняет.
 * Соединение — токен → `uuid` → сессия → `PageConnection` и `hello` с
 * контекстом, место — из `PersonPlaces`. Уведомления — в `delivery`.
 * Допущения: отзыв токена открытое соединение не рвёт; признаки заместителя
 * в контексте — на момент соединения и последнего `renew`.
 */
export class PageHost<U extends Identified> implements PageServerPort {
  readonly delivery = new PageDelivery();
  private readonly contexts: RenderContexts<U>;
  private readonly guestLimit: number;
  private guests = 0;
  /** Предел гостей уже в логе: следующая запись — после освободившегося места. */
  private guestsWarned = false;
  /** Открытые соединения по `uuid`: кому идёт `context`. */
  private readonly connected = new Map<string, Set<PageConnection<U>>>();
  /** Идущие `connect` по `uuid`: `renew` помечает их контекст устаревшим. */
  private readonly connecting = new Map<string, Set<PageContextMark>>();
  /** Идущий пересчёт `uuid`: не больше одного. */
  private readonly renewals = new Map<string, PageRenewal>();

  /**
   * Приложение другого канала, сервер без `app` или с другим приложением
   * (D-UI-284), `guests` не целое от нуля, `guestCalls` не целое от 1 до
   * `CALL_LIMIT` — ошибка сборки, бросок.
   */
  constructor(private readonly spec: PageHostSpec<U>) {
    if (spec.app.channel !== PAGE_CHANNEL) {
      throw new Error(
        `PageHost: приложение ${spec.app.name} канала ${spec.app.channel}, а не ${PAGE_CHANNEL}`,
      );
    }
    const served = spec.server.app;
    if (served === undefined) {
      throw new Error(
        `PageHost: у сервера нет поля app — передайте приложение ${spec.app.name}: new UiServer({ app, set: app.set, … })`,
      );
    }
    if (served !== spec.app) {
      throw new Error(
        `PageHost: сервер собран с приложением ${served.name}, а не ${spec.app.name}`,
      );
    }
    this.guestLimit = spec.guests ?? GUEST_LIMIT;
    if (!Number.isInteger(this.guestLimit) || this.guestLimit < 0) {
      throw new Error(
        `PageHost: guests — целое от нуля, а не ${this.guestLimit}`,
      );
    }
    const calls = spec.guestCalls ?? CALL_LIMIT;
    if (!Number.isInteger(calls) || calls < 1 || calls > CALL_LIMIT) {
      throw new Error(
        `PageHost: guestCalls — целое от 1 до ${CALL_LIMIT}, а не ${calls}`,
      );
    }
    this.contexts = new RenderContexts(spec.callers, spec.places);
  }

  /**
   * Соединение по токену; сообщения клиенту — через `PageOutbox`, строкой с
   * пределом длины (D-UI-71). Токен не по схеме или неизвестен, сбой порта
   * личности или места, у личности уже `CONNECTION_LIMIT` соединений или у
   * хоста — предел гостей (вызывающий без субъекта, D-UI-237) —
   * `refused`, клиенту ничего не отправлено. Контекст `hello` с переводом
   * субъекта собирается до `attach`: бросок перевода соединения не занимает.
   * После пуша `hello` — без `await`: связь отдаётся сразу.
   */
  async connect(
    token: string,
    push: (text: string) => void,
  ): Promise<Result<ServerLink, 'refused'>> {
    if (!v.is(PageId, token)) return err('refused');
    const uuid = await this.identify(token);
    if (uuid === undefined) return err('refused');
    const mark: PageContextMark = { stale: false };
    const marks = this.connecting.get(uuid) ?? new Set();
    this.connecting.set(uuid, marks.add(mark));
    try {
      let context: CallerContext<U> | undefined;
      do {
        mark.stale = false;
        context = await this.context(uuid, HOST_LOGS.context);
        if (context === undefined) return err('refused');
      } while (mark.stale);
      // Отсюда до конца — без `await`: пометка, предел, `attach` и `hello`.
      return this.open(uuid, context, push);
    } finally {
      marks.delete(mark);
      if (marks.size === 0) this.connecting.delete(uuid);
    }
  }

  /**
   * Права человека сменились (D-UI-239): контекст пересчитывается и уходит
   * всем его соединениям этого хоста сообщением `context`; место и язык
   * пересчитываются тоже. Зови после записи новых прав; процессов несколько —
   * в каждом. Только тот же человек: смена человека — новое соединение.
   * Сбой пересчёта — контекст без субъекта. Второй вызов во время пересчёта
   * повторяет его один раз. Промис — когда сообщения отправлены; не
   * отклоняется.
   */
  renew(uuid: string): Promise<void> {
    for (const mark of this.connecting.get(uuid) ?? []) mark.stale = true;
    const running = this.renewals.get(uuid);
    if (running !== undefined) {
      running.again = true;
      return running.done;
    }
    if (!this.connected.has(uuid)) return Promise.resolve();
    const renewal: PageRenewal = { again: false, done: Promise.resolve() };
    this.renewals.set(uuid, renewal);
    renewal.done = this.resend(uuid, renewal);
    return renewal.done;
  }

  private async resend(uuid: string, renewal: PageRenewal): Promise<void> {
    let wired: HelloContext | undefined;
    do {
      renewal.again = false;
      const context = await this.context(uuid, HOST_LOGS.renew);
      wired = context === undefined ? undefined : this.wired(context);
    } while (renewal.again);
    this.renewals.delete(uuid);
    for (const connection of this.connected.get(uuid) ?? []) {
      connection.renew(wired);
    }
  }

  /** Принять соединение с готовым контекстом: пределы, `attach`, `hello`. */
  private open(
    uuid: string,
    context: CallerContext<U>,
    push: (text: string) => void,
  ): Result<ServerLink, 'refused'> {
    const hello = this.wired(context);
    // Проверка — после последнего `await`: до `attach` соединений не прибудет.
    if (this.delivery.connections(uuid) >= CONNECTION_LIMIT) {
      return err('refused');
    }
    const guest = context.subject === undefined;
    if (guest && !this.admitGuest()) return err('refused');
    /** Место гостя занято этим соединением и ещё не отдано. */
    let seated = guest;
    const outbox = new PageOutbox({
      send: push,
      logger: this.spec.logger,
      source: PAGE_CHANNEL,
    });
    const { guestCalls } = this.spec;
    const connection = new PageConnection({
      session: this.spec.server.session(this.source(uuid)),
      context: hello,
      ...(guest && guestCalls !== undefined ? { callsAtOnce: guestCalls } : {}),
      push: (message) => outbox.push(message),
      logger: this.spec.logger,
      source: PAGE_CHANNEL,
    });
    this.delivery.attach(uuid, connection);
    const own = this.connected.get(uuid) ?? new Set();
    this.connected.set(uuid, own.add(connection));
    outbox.push({ kind: 'hello', context: hello });
    return ok({
      guest,
      receive: (raw) => connection.receive(raw),
      close: () => {
        this.delivery.detach(uuid, connection);
        own.delete(connection);
        if (own.size === 0 && this.connected.get(uuid) === own) {
          this.connected.delete(uuid);
        }
        connection.close();
        if (!seated) return;
        seated = false;
        this.guests -= 1;
        this.guestsWarned = false;
      },
    });
  }

  /** Занять место гостя; мест нет — `false` и один `warn` на переполнение. */
  private admitGuest(): boolean {
    if (this.guests < this.guestLimit) {
      this.guests += 1;
      return true;
    }
    if (!this.guestsWarned) {
      this.guestsWarned = true;
      this.spec.logger.warn(PAGE_CHANNEL, HOST_LOGS.guests);
    }
    return false;
  }

  /**
   * `uuid` по токену; не узнал — `undefined`. Сбой порта — `error` без токена
   * и текста броска (ERR-07) и тоже `undefined`: соединение не открывается.
   */
  private async identify(token: string): Promise<string | undefined> {
    try {
      return await this.spec.tokens(token);
    } catch {
      this.spec.logger.error(PAGE_CHANNEL, HOST_LOGS.tokens);
      return undefined;
    }
  }

  /** Источник вызывающего сессии: личность — из токена, канал следа — страничный. */
  private source(uuid: string): CallerSource<U> {
    return {
      subjectId: uuid,
      channel: { name: PAGE_CHANNEL },
      resolve: (trace) => this.spec.callers.resolve(uuid, trace),
    };
  }

  /**
   * Контекст `hello` (D-UI-99): место и признаки; субъект — только в форме
   * `subjectToWire` проекта. Без перевода или без субъекта поля нет: объект
   * субъекта на провод не уходит. Бросок перевода или результат не из JSON —
   * `error` без текста броска (ERR-07) и контекст без субъекта: действия по
   * правам код экрана скроет, сервер проверяет каждый вызов сам.
   */
  private wired(context: CallerContext<U>): HelloContext {
    const { locale, timeZone, delegate, readOnly, subject } = context;
    const view: ViewContext = { locale, timeZone, delegate, readOnly };
    const toWire = this.spec.subjectToWire;
    if (toWire === undefined || subject === undefined) return view;
    try {
      const wired = { ...view, subject: toWire(subject) };
      // Не из JSON бросил бы `hello` уже после `attach`: место не освободить.
      JSON.stringify(wired);
      return wired;
    } catch {
      this.spec.logger.error(PAGE_CHANNEL, HOST_LOGS.subject);
      return view;
    }
  }

  /**
   * Контекст рендера соединения — `RenderContexts` по `uuid` токена. Сбой
   * порта места или вызывающего — `error` с текстом `failure`, без текста
   * броска, и `undefined`.
   */
  private async context(
    uuid: string,
    failure: string,
  ): Promise<CallerContext<U> | undefined> {
    // Id запроса соединения создаёт сервер: признак `generated` честен,
    // предупреждать не о чем.
    const trace = Trace.fromRequest(
      { channel: { name: PAGE_CHANNEL } },
      () => {},
    );
    try {
      return await this.contexts.of(uuid, trace);
    } catch {
      this.spec.logger.error(PAGE_CHANNEL, failure);
      return undefined;
    }
  }
}
