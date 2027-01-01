import type {
  AnyEventDef,
  AnyUseCaseDef,
  Caller,
  DomainError,
  Identified,
  Result,
  Trace,
  TraceChannel,
  TraceJson,
} from 'dmg-core';
import type { AppContext } from 'dmg-core/app';
import type { AddressJson } from '../address/address-codec.types';
import type { AnyUiAppDef } from '../manifest/ui-app-def.types';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import type { AppCodeLoaders } from '../runtime/app-code-loaders';
import type { ViewContext } from '../runtime/context.types';
import type { NotificationOutlink } from '../runtime/notification-targets.types';
import type { UiObserver } from '../runtime/ui-observer.types';
import type { Place } from '../screen/action-context.types';
import type { UcDispatch } from './ucs-dispatch.types';

/**
 * Источник вызывающего одной сессии канала: личность → `Caller` на каждый
 * вызов с его следом. `subjectId` — субъект для сопоставления событий (у
 * заместителя — замещаемый); `channel` — канал следа вызовов сессии.
 */
export type CallerSource<U extends Identified> = {
  readonly subjectId: string | undefined;
  readonly channel?: TraceChannel;
  resolve(trace: Trace): Promise<Result<Caller<U>, DomainError>>;
};

/**
 * Контекст личности на сервере (D-UI-98): контекст вида и субъект вызывающего
 * в типе проекта — до провода, где субъект становится JSON (D-UI-99).
 */
export type CallerContext<U extends Identified> = ViewContext & {
  readonly subject?: U;
};

/** Вызывающий получателя уведомления по его `uuid` и следу события. */
export type RecipientCallers<U extends Identified> = {
  resolve(uuid: string, trace: Trace): Promise<Result<Caller<U>, DomainError>>;
};

/** Место личности по её uuid на сигнал; источник (профиль, язык транспорта) — проекта. */
export type PersonPlaces = {
  place(uuid: string, trace: Trace): Promise<Place>;
};

/**
 * Действие доставленного уведомления: имя в `actions` Def, вход UC и ответ
 * на успех с подстановками `{путь}` из данных получателя (D-UI-175).
 */
export type NotificationActionInput = {
  readonly name: string;
  readonly input: unknown;
  /**
   * `reply` Def, заполненный при доставке; ключ есть только у текста с
   * подстановкой — без неё канал берёт `reply` из Def.
   */
  readonly reply?: string;
};

export type { NotificationOutlink } from '../runtime/notification-targets.types';

/** Уведомление одному получателю; `cause.eventId` — для отсева повторов каналом. */
export type DeliveredNotification = {
  /** `id` уведомления в графе. */
  readonly notification: string;
  readonly recipient: string;
  readonly data: unknown;
  readonly links: readonly AddressJson[];
  /**
   * Действия уведомления: имя из `actions` Def, вход UC из payload и готовый
   * `reply` у текста с подстановкой; подпись канал берёт из Def.
   */
  readonly actions: readonly NotificationActionInput[];
  /**
   * Действия-ссылки с непустым адресом в порядке Def (D-UI-168); без
   * адресов ключа нет.
   */
  readonly outlinks?: readonly NotificationOutlink[];
  readonly cause: { readonly event: string; readonly eventId: string };
  readonly trace: TraceJson;
};

/**
 * Исход доставки уведомления каналом (D-UI-211): дошло до получателя; повтор
 * по событию, уже доставленному; не дошло (получателя нет в канале, отказ).
 */
export type DeliveryOutcome = 'delivered' | 'repeat' | 'undelivered';

/**
 * Доставка уведомления каналом (D-UI-211): исход — запись наблюдателя;
 * `void` — как `delivered` (порт до исхода). Сбой — бросок, сервер его логирует.
 */
export type NotificationDelivery = {
  // biome-ignore lint/suspicious/noConfusingVoidType: порт без исхода (`Promise<void>`) остаётся совместимым.
  deliver(notification: DeliveredNotification): Promise<DeliveryOutcome | void>;
};

/** Адресат-место уведомления (D-UI-143): ключ сообщества и handle темы. */
export type PlaceRecipient = {
  readonly community: string;
  readonly topic: string;
};

/**
 * Уведомление месту: ни получателя-человека, ни ссылок — ссылки-варианты
 * ведут в личный диалог, которого у места нет; `cause.eventId` — для отсева
 * повторов каналом.
 */
export type DeliveredPlaceNotification = {
  /** `id` уведомления в графе. */
  readonly notification: string;
  readonly community: string;
  readonly topic: string;
  readonly data: unknown;
  readonly cause: { readonly event: string; readonly eventId: string };
  readonly trace: TraceJson;
};

/**
 * Доставка уведомления месту (D-UI-143) с исходом по D-UI-211: исход — запись
 * наблюдателя; `void` — как `delivered`. Сбой — бросок, сервер его логирует.
 */
export type PlaceDelivery = {
  deliver(
    notification: DeliveredPlaceNotification,
    // biome-ignore lint/suspicious/noConfusingVoidType: порт без исхода (`Promise<void>`) остаётся совместимым.
  ): Promise<DeliveryOutcome | void>;
};

/** Узел канала (сигналы канала): вызывает `uses`, слушает `listens`. */
export type ChannelNode = {
  readonly id: string;
  readonly uses: readonly AnyUseCaseDef[];
  readonly listens: readonly AnyEventDef[];
};

/** Шина и лог приложения, которые нужны серверу UI. */
export type ServerContext = Pick<AppContext, 'bus' | 'logger'>;

/**
 * Сборка `UiServer`: набор, бэкенд вызова, шина и узлы канала. `app` того же
 * набора сужает вызовы и подписки сессий до приложения (D-UI-284): операция,
 * нужная каналу, но объявленная только чужим экраном, называется в
 * `nodes[].uses`.
 */
export type UiServerSpec<U extends Identified> = {
  readonly set: AnyUiSetDef;
  readonly app?: AnyUiAppDef;
  readonly dispatch: UcDispatch<U>;
  readonly context: ServerContext;
  readonly nodes?: readonly ChannelNode[];
};

/** Сборка `UiNotifier` одного приложения UI. */
export type UiNotifierSpec<U extends Identified> = {
  readonly app: AnyUiAppDef;
  readonly codes: AppCodeLoaders;
  readonly dispatch: UcDispatch<U>;
  readonly callers: RecipientCallers<U>;
  /**
   * Место человека-получателя (язык, зона) — тот же порт, что у беседы и
   * сервера: код уведомления человеку и вклады в нём получают `place` (R-69).
   */
  readonly people: PersonPlaces;
  readonly delivery: NotificationDelivery;
  /** Доставка уведомлений в место; обязательна, если такие уведомления есть (D-UI-143). */
  readonly places?: PlaceDelivery;
  readonly observer: UiObserver;
  readonly context: ServerContext;
};
