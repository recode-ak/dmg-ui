import type {
  AnyUseCaseDef,
  OutputOf,
  ReviveSubject,
  SerializedResult,
} from 'dmg-core';
import type {
  Address,
  AddressJson,
  AnyScreenDef,
  AnyUiAppDef,
  AppCodeLoaders,
  InstanceView,
  RefreshSignal,
  Refusal,
  ScreenInstance,
  UiFault,
  UiIds,
  UiObserver,
} from 'dmg-ui';
import type { PageRoute } from '../url/page-urls.types';
import type { PageLink } from '../view/page-form.types';
import type { PageConfirm, PageViewState } from '../view/page-view-state.types';
import type { ViewCell } from '../view/view-cell';
import type {
  HelloContext,
  RefusedMessage,
  ResultMessage,
  SignalMessage,
  WatchRefusedMessage,
} from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import type { PAGE_REGIONS, PAGE_ROOT_REGION } from './page-client.const';
import type { PageClock } from './page-clock.types';
import type { PageHistoryPort, PageStepPlace } from './page-history.types';
import type { PageTraces } from './page-traces';
import type { PageWords } from './page-words';

/** Области страницы: основная, соседняя и модальная — по перечню `PAGE_REGIONS`. */
export type PageRegionName = (typeof PAGE_REGIONS)[number];

/** Область, которую можно закрыть: корневая всегда с экраном. */
export type PageClosableRegion = Exclude<
  PageRegionName,
  typeof PAGE_ROOT_REGION
>;

/**
 * Объявление приложения страниц: переход на экран открывается в области.
 * Экран и приложение UI об областях не знают — решает канал.
 */
export type PagePlacement = {
  readonly screen: AnyScreenDef;
  readonly region: PageRegionName;
};

/**
 * Связь и контекст вкладки (`PageClient.session`): контекст — в форме
 * провода; субъекта нет, когда его не восстановил `reviveSubject`.
 */
export type PageSession = {
  readonly link: 'online' | 'offline';
  readonly context: HelloContext;
};

/**
 * Сборка вкладки: приложение UI, сборка его кода, маршруты (шаблоны пути — входы
 * приложения, D-UI-76) и клиентский конец провода. `UiServer` клиенту не
 * виден — только провод; представлений клиент не берёт — текст строит цель
 * показа.
 */
export type PageClientSpec = {
  readonly app: AnyUiAppDef;
  readonly codes: AppCodeLoaders;
  readonly routes: readonly PageRoute[];
  readonly end: ClientEnd;
  /** Куда открывать переходы на экраны; без объявления — по положению. */
  readonly placements?: readonly PagePlacement[];
  readonly observer: UiObserver;
  /**
   * Часы срока отсева повторов и ожидания действий при смене прав; по
   * умолчанию — `PageSystemClock`.
   */
  readonly clock?: PageClock;
  /** Id запросов следа; по умолчанию — `crypto.randomUUID`. */
  readonly requestIds?: () => string;
  /** Сырые броски кода экранов и слушателей вида — для диагностики. */
  readonly faults?: (fault: UiFault) => void;
  /** История вкладки: шаги, «Назад», перезагрузка (D-UI-81); без порта истории нет. */
  readonly history?: PageHistoryPort;
  /**
   * Правило шага приложения (D-UI-104): ключ места по адресу корня — смена
   * ключа даёт новую запись истории. По умолчанию — экран корня (D-UI-97).
   */
  readonly stepPlace?: PageStepPlace;
  /**
   * Субъект проекта из JSON `hello.context.subject` (пара `subjectToWire`
   * сервера, D-46, D-UI-99): зовётся один раз на соединение. Бросок —
   * субъекта нет (действия по правам кода экрана скрыты), запись в `faults`.
   * Без порта субъекта у кода нет.
   */
  readonly reviveSubject?: ReviveSubject<unknown>;
  /**
   * Незнакомый адрес (D-UI-299): `entry` — имя входа приложения, чей экран
   * встаёт в `main` без заметки; `note` — слова взамен «Страница не найдена»
   * там, где своего экрана нет (`main` без `entry`, прочие области). Без
   * обоих — вход `start` с «Страница не найдена».
   */
  readonly notFound?: { readonly entry?: string; readonly note?: string };
};

/**
 * Исход `PageClient.call` (D-UI-238). `refused` не значит «не записано»: ответ
 * длиннее предела провода заменяется отказом уже после исполнения.
 * Повтор того же входа — с ключом из исхода: исполненную команду сервер
 * узнает. Исключения: `REQUEST_CONFLICT` `executed` — повторять нечего;
 * `input` — новый ключ после проверки. При `SERVICE_UNAVAILABLE` и
 * `SERVER_INTERNAL` сначала проверь, записано ли: ключ мог освободиться, и
 * команда исполнится заново.
 */
export type PageCallOutcome<U extends AnyUseCaseDef> =
  | { readonly kind: 'done'; readonly value: OutputOf<U> }
  /** Ответ сервера с отказом; ключ — тот, с которым ушёл вызов. */
  | {
      readonly kind: 'refused';
      readonly refusal: Refusal;
      readonly requestId: string;
    }
  /** Связи нет: на сервер не ушло. */
  | { readonly kind: 'unsent' }
  /** Связь оборвалась после отправки; ключ — для повтора с тем же входом. */
  | { readonly kind: 'unknown'; readonly requestId: string };

/**
 * Что отправка знает про повтор и версию записи: `requestId` формы (черновик
 * одной отправки) едет в след вызова, `expectedVersion` правки — в запрос
 * действия к экземпляру.
 */
export type SubmitMeta = {
  readonly requestId?: string;
  readonly expectedVersion?: number;
};

/**
 * Подтверждение с тем, что нужно для повтора входа с `confirmed: true`:
 * вход, ревизия вида и мета `submit` — «Да» шлёт ровно те же.
 */
export type PendingConfirm = PageConfirm & {
  readonly revision: number;
  /** Вопрос задала отправка формы: «Да» сверяется так же. */
  readonly form?: true;
  readonly meta?: SubmitMeta;
};

/**
 * Одна область: ячейка состояния, живой экземпляр и отписка его `onChange`,
 * слова, адрес идущего открытия, жетоны открытия, перечитывания и
 * восстановления, признак «данные с прежнего соединения».
 */
export type RegionSlot = {
  readonly cell: ViewCell<PageViewState>;
  instance: ScreenInstance | undefined;
  unlisten: (() => void) | undefined;
  /** Всё, что область говорит о прошедшем: правила — `PageWords`. */
  words: PageWords;
  /**
   * Жетон последнего открытия другого экрана или очистки: перечитывание и
   * «Повторить» его не меняют.
   */
  visit: number;
  /** Последнее нажатое действие: когда и на каком экземпляре. */
  press: { readonly at: number; readonly instance: ScreenInstance } | undefined;
  /**
   * Адрес последнего открытия — для «Повторить» (D-UI-249). Отказ открытия
   * и перечитывания его не трогает, очистка области забывает.
   */
  last: AddressJson | undefined;
  /** Адрес открытия, ждущего экземпляра; есть — область в `loading`. */
  loading: AddressJson | undefined;
  /** Жетон последнего начатого открытия или очистки. */
  ticket: number;
  /** Жетон идущего перечитывания по сигналу. */
  refresh: number | undefined;
  /** Жетон идущего восстановления по новому соединению. */
  resync: number | undefined;
  /**
   * Данные слота прочитаны по прежнему соединению или ждут соединения:
   * состояние — `stale: 'offline'`, действия отключены (D-UI-74).
   */
  offline: boolean;
  /** Последний готовый вид экземпляра — на случай отказа из-за обрыва (D-UI-241). */
  held: InstanceView | undefined;
};

/**
 * Открытие того же экрана («Повторить», D-UI-249): область не открыта заново,
 * исход действия, начатого до него, доходит словами. `sameScreen` — что она
 * переносит из сказанного.
 */
export type PageSameScreen = { readonly sameScreen: PageWords };

/**
 * Уведомление во входящих вкладки: `id` уведомления, данные — как пришли,
 * после проверки схемой Def, — ссылки на экраны и кнопки-ссылки. Текста нет:
 * его строит представление.
 */
export type PageInboxEntry = {
  readonly notification: string;
  readonly data: unknown;
  readonly links: readonly AddressJson[];
  /**
   * Кнопки-ссылки: подпись — из Def уведомления по имени, адрес — как пришёл
   * (не проверен: `href` ставит представление по `ExternalUrl`). Ключа нет,
   * когда ссылок нет.
   * @see D-UI-168
   */
  readonly outlinks?: readonly PageLink[];
};

/**
 * Сборка входящих: набор для поиска Def уведомления, наблюдатель и след для
 * записей `defect`, часы отсева и порт броска слушателя источника.
 */
export type PageInboxSpec = {
  readonly ids: UiIds;
  readonly observer: UiObserver;
  readonly traces: PageTraces;
  readonly clock: PageClock;
  readonly onFault: (error: unknown) => void;
};

/** Отсев повторов: предел ключей и срок ключа (мс) по часам вкладки. */
export type PageSeenKeysSpec = {
  readonly limit: number;
  readonly ttl: number;
  readonly clock: PageClock;
};

/** Снимок экземпляра области в форме JSON: без поля `state`, если его нет. */
export type PageSlotJson = {
  readonly address: AddressJson;
  readonly revision: number;
  readonly state?: unknown;
};

/** Снимок вкладки: области с экземпляром; пустой области в снимке нет. */
export type PageSnapshot = Readonly<
  Partial<Record<PageRegionName, PageSlotJson>>
>;

/** Сообщения сервера, которые разбирают порты исполнителя. */
export type PortMessage =
  | ResultMessage
  | SignalMessage
  | WatchRefusedMessage
  | RefusedMessage;

/** Подписка портов: слушатель исполнителя и адрес — для отвода сигнала. */
export type PortWatch = {
  readonly listener: (signal: RefreshSignal) => void;
  readonly address: AddressJson;
};

/**
 * Переход без связи, ждущий соединения: жетон открытия области, адрес,
 * снимок экземпляра для восстановления (переход по записи истории) и промис
 * вызывающего.
 */
export type DeferredOpen = {
  readonly ticket: number;
  readonly address: Address;
  readonly json?: unknown;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
};

/** Вызов UC, ждущий ответа сервера. */
export type PendingCall = {
  readonly resolve: (result: SerializedResult) => void;
  readonly reject: (error: Error) => void;
};
