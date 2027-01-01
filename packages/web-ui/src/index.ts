// Страничный канал `dmg-ui/web-ui`. Модуль страницы — часть со своим кодом
// (`module/`): паспорт, договор `show`/`update`/`remove`, место `ModuleSlot`,
// связка с областью клиента `RegionModules` и `ModulePages`; правила каркаса
// страницы — `ModuleShell`, место области `regionPlace` и «Повторить» места
// модуля `retryModule`. Узел модуля — параметр типа: DOM в пакете нет.
// Половины разделены границей JSON — клиент
// (`client/`) видит только конец провода, сервер (`server/`) — только строки
// клиента; представления (`view/`) видят только источник состояния и цель
// показа. Провод — в памяти (`PageWire`) или на сокете: мост сокета сервера
// `PageSockets`, ворота запроса соединения `PageGate` и конец сокета клиента
// `PageSocketEnd` с адаптером `PageBrowserSocket`; переподключатель `PageReconnector` даёт вкладке новый
// конец (`PageClient.attach`). Входящие вкладки — источник вида
// `PageClient.inbox()`; время вкладки — порт `PageClock` с умолчанием
// `PageSystemClock`; история вкладки — порт `PageHistoryPort` с привязкой
// `PageBrowserHistory` поверх узкого типа окна `PageBrowserWindow` (D-UI-81),
// правило шага приложения — `PageStepPlace` (D-UI-104).
// Маршрут `PageRouteDef` и кодек адреса в URL `PageUrls` лежат в `url/`
// (D-UI-76): строка на входе и выходе, без браузера.
// Пределы строки кадра `MAX_CLIENT_TEXT`, `MAX_SERVER_TEXT` нужны привязке
// сервера сокетов: от них считаются `maxPayloadLength` и `backpressureLimit`.
// Внутренние `WirePorts`, `PageConnection`, `PageOutbox`, `serverFrame`,
// `PageRegions`, `PagePlacements`, `PageInbox`, `PageLeftActs`, `PageSeenKeys`,
// `ViewCell`, `PageFormSets`, `PageTextPresenter`, `PagePath`, `PageParams`, `PageLayoutUrls`,
// `PageHistory`, `PageHistoryRecord`, `PageStepKey`, `PageOverlay` наружу
// не выходят. Жест показывает ожидаемый итог до ответа — функция
// представления `PageExpected` (D-UI-84). Областей три — основная, соседняя и модальная
// (`PageRegionName`): куда открыть переход, объявляет приложение страниц
// (`PagePlacement`). Лишнее нажатие (второй щелчок подряд, повтор зажатого
// Enter) называет `RepeatPress`; гасит его каркас.

export { PageBrowserDrafts } from './client/page-browser-drafts';
export type { PageBrowserStorageWindow } from './client/page-browser-drafts.types';
export { PageBrowserHistory } from './client/page-browser-history';
export { PageBrowserSocket } from './client/page-browser-socket';
export {
  type PageCallOutcome,
  PageClient,
  type PageClientSpec,
  type PageInboxEntry,
  type PageLeftAct,
  type PagePlacement,
  type PageRegionName,
  type PageSession,
  type PageSlotJson,
  type PageSnapshot,
} from './client/page-client';
export type { SubmitMeta } from './client/page-client.types';
export type { PageClock } from './client/page-clock.types';
export type {
  PageBrowserWindow,
  PageHistoryEntry,
  PageHistoryPort,
  PageStepPlace,
} from './client/page-history.types';
export { PageReconnector } from './client/page-reconnector';
export type { PageReconnectorSpec } from './client/page-reconnector.types';
export type {
  PageDialFailure,
  PageSocket,
  PageSocketEvents,
} from './client/page-socket.types';
export { PageSocketEnd } from './client/page-socket-end';
export { PageSystemClock } from './client/page-system-clock';
export { PageText } from './client/page-text';
export {
  type PageAppSpec,
  PageGraphProvider,
  type PageGraphSpec,
} from './graph/page-graph-provider';
export { MODULE_CONTRACT } from './module/module.const';
export type {
  AppGiven,
  ModuleCode,
  ModuleEntry,
  ModuleGiven,
  ModuleHolder,
  ModuleHost,
  ModulePage,
  ModulePassport,
  ModuleRegion,
  ModuleSendOutcome,
  ModuleSlotGiven,
  Shown,
  SlotState,
  Unlinked,
} from './module/module.types';
export { ModulePages, type ModulePagesSpec } from './module/module-pages';
export { ModulePassports } from './module/module-passports';
export { retryModule, retryStays } from './module/module-retry';
export {
  ModuleShell,
  type ModuleShellSpec,
  type PageNotice,
  type RegionBar,
} from './module/module-shell';
export { ModuleSlot, type ModuleSlotSpec } from './module/module-slot';
export { ModuleView, ModuleViews } from './module/module-views';
export { RegionModules, type RegionModulesSpec } from './module/region-modules';
export { type RegionPlace, regionPlace } from './module/region-place';
export type { ShellNote, ShellNoteLink } from './module/shell-notes';
export { PAGE_CHANNEL } from './page-channel.const';
export { PageGate } from './server/page-gate';
export {
  PageHost,
  type PageHostSpec,
  type PageLogger,
} from './server/page-host';
export { PageLogThrottle } from './server/page-log-throttle';
export type {
  PageAdmission,
  PageFrameLimit,
  PageFramesSpec,
  PageGateRefusal,
  PageGateSpec,
  PageHeaders,
  PageServerSocket,
  PageSocketsSpec,
} from './server/page-server.types';
export { PageSockets } from './server/page-sockets';
export {
  type AnyPageRouteDef,
  type NormalizedPageRoute,
  PageRouteDef,
  type PageRouteSpec,
} from './url/page-route-def';
export {
  type PageRoute,
  type PageUrlRejection,
  PageUrls,
  type PageUrlsSpec,
} from './url/page-urls';
export { adoptDrafts } from './view/adopt-drafts';
export { AppPageViews } from './view/app-page-views';
export { FormStepper } from './view/form-stepper';
export type { StepChip } from './view/form-stepper.types';
export { FormSubmitGate } from './view/form-submit-gate';
export { LinkClick } from './view/link-click';
export type { LinkFacts } from './view/link-click.types';
export type { DraftStore, PageDrafts } from './view/page-drafts.types';
export { PAGE_FORM_LIMITS } from './view/page-form.const';
export type {
  PageForm,
  PageFormSet,
  PageFormSpec,
  PageLink,
  PageRowBlock,
  PageRowButton,
} from './view/page-form.types';
export { PageFormModel } from './view/page-form-model';
export { PageMemoryDrafts } from './view/page-memory-drafts';
export { PageNotes } from './view/page-notes';
export type {
  PageRegionPresenter,
  PageTextTarget,
} from './view/page-region-presenter.types';
export { PAGE_TEXTS, PageRenderer } from './view/page-renderer';
export type {
  PageConfirm,
  PageExpected,
  PageStaleReason,
  PageViewState,
  PageViewStatus,
} from './view/page-view-state.types';
export {
  type AnyPageNotePresenter,
  type AnyPagePresenter,
  PageNotePresenter,
  type PageNoteRender,
  PagePresenter,
  type PageScreenRender,
  PageViews,
} from './view/page-views';
export { type PressFacts, RepeatPress } from './view/repeat-press';
export type { ViewSource } from './view/view-source.types';
export { WidgetKeys } from './view/widget-keys';
export { WidgetRegistry } from './view/widget-registry';
export { ClientMessage, ServerMessage } from './wire/page-messages';
export type {
  CallMessage,
  ContextMessage,
  HelloContext,
  HelloMessage,
  NotificationMessage,
  PageOutlink,
  PageRefusal,
  PingMessage,
  PongMessage,
  RefusedMessage,
  ResultMessage,
  SignalMessage,
  UnwatchMessage,
  WatchMessage,
  WatchRefusedMessage,
} from './wire/page-messages.types';
export { PageWire } from './wire/page-wire';
export { MAX_CLIENT_TEXT, MAX_SERVER_TEXT } from './wire/page-wire.const';
export type {
  ClientEnd,
  PageServerPort,
  ServerLink,
} from './wire/page-wire.types';
