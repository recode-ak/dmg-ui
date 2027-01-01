import { describe, expect, it } from 'bun:test';
import type {
  AppGiven,
  DraftStore,
  ModuleCode,
  ModuleEntry,
  ModuleGiven,
  ModuleHolder,
  ModuleHost,
  ModulePage,
  ModulePages,
  ModulePagesSpec,
  ModulePassport,
  ModuleRegion,
  ModuleSendOutcome,
  ModuleShellSpec,
  ModuleSlotSpec,
  PageAdmission,
  PageBrowserStorageWindow,
  PageBrowserWindow,
  PageClientSpec,
  PageClock,
  PageDialFailure,
  PageDrafts,
  PageExpected,
  PageForm,
  PageFormModel,
  PageFormSet,
  PageFormSpec,
  PageFramesSpec,
  PageGateRefusal,
  PageGateSpec,
  PageHeaders,
  PageHistoryEntry,
  PageHistoryPort,
  PageInboxEntry,
  PageNotice,
  PagePlacement,
  PageReconnectorSpec,
  PageRegionPresenter,
  PageRoute,
  PageServerSocket,
  PageSocket,
  PageSocketEvents,
  PageSocketsSpec,
  PageStaleReason,
  PageTextTarget,
  PageUrlRejection,
  PageUrlsSpec,
  PageViewState,
  PageViewStatus,
  RegionBar,
  RegionModulesSpec,
  RegionPlace,
  Shown,
  SlotState,
  StepChip,
  SubmitMeta,
  ViewSource,
} from 'dmg-ui/web-ui';

// Составы входов страничного пакета: канал, его имя, контракт представления,
// текстовая страница, сообщения, провод в памяти, мост и конец сокета,
// переподключатель и часы вкладки, ворота соединения, кодек адреса в URL,
// модель формы области на ядре формы, реестр виджетов, шаговый режим и ворота
// «Отправить», привязка истории вкладки — в `dmg-ui/web-ui`;
// договор модуля страницы, место и связка с клиентом; подставные часы и история — в `dmg-ui/web-ui/testing`; привязка учебного
// проекта к каналу — вход `dmg-ui/example`. Внутренние помощники клиента,
// представлений, сервера, истории и кодека адреса наружу не выходят.

const WEB_UI = [
  'AppPageViews',
  'ClientMessage',
  'FormStepper',
  'FormSubmitGate',
  'LinkClick',
  'MAX_CLIENT_TEXT',
  'MAX_SERVER_TEXT',
  'MODULE_CONTRACT',
  'ModulePages',
  'ModulePassports',
  'ModuleShell',
  'ModuleSlot',
  'ModuleView',
  'ModuleViews',
  'PAGE_CHANNEL',
  'PAGE_FORM_LIMITS',
  'PAGE_TEXTS',
  'PageBrowserDrafts',
  'PageBrowserHistory',
  'PageBrowserSocket',
  'PageClient',
  'PageFormModel',
  'PageGate',
  'PageGraphProvider',
  'PageHost',
  'PageLogThrottle',
  'PageMemoryDrafts',
  'PageNotePresenter',
  'PageNotes',
  'PagePresenter',
  'PageReconnector',
  'PageRenderer',
  'PageRouteDef',
  'PageSocketEnd',
  'PageSockets',
  'PageSystemClock',
  'PageText',
  'PageUrls',
  'PageViews',
  'PageWire',
  'RegionModules',
  'RepeatPress',
  'ServerMessage',
  'WidgetKeys',
  'WidgetRegistry',
  'adoptDrafts',
  'regionPlace',
  'retryModule',
  'retryStays',
];

describe('вход dmg-ui/web-ui', () => {
  it('состав — клиент, представления, рендерер, текстовая страница, граф и маршруты, сервер, сообщения, провод в памяти, мост и конец сокета, переподключатель и часы, ворота, кодек адреса в URL, модель формы, реестр виджетов, шаговый режим и ворота «Отправить», привязка истории, модуль страницы', async () => {
    expect(Object.keys(await import('dmg-ui/web-ui')).sort()).toEqual(WEB_UI);
  });

  it('пределы кадра экспортируются: клиент — 64 КиБ, сервер — 1 МиБ', async () => {
    const { MAX_CLIENT_TEXT, MAX_SERVER_TEXT } = await import('dmg-ui/web-ui');

    expect(MAX_CLIENT_TEXT).toBe(65536);
    expect(MAX_SERVER_TEXT).toBe(1048576);
  });

  it('имя канала прежнее', async () => {
    const { PAGE_CHANNEL } = await import('dmg-ui/web-ui');

    expect(PAGE_CHANNEL).toBe('dmg-ui-pages');
  });
});

/**
 * Состав типов контракта представления во входе `dmg-ui/web-ui`. Типы
 * стираются при запуске, поэтому их проверяет `tsc` проверки репо: тип
 * пропал из входа, поле состояния исчезло или сменилась форма метода — файл
 * не компилируется. Рантайм-утверждения нет: оно проверяло бы только себя.
 */
export type WebUiViewTypes = [
  PageViewStatus,
  PageStaleReason,
  PageViewState['status'],
  PageViewState['address'],
  PageViewState['view'],
  PageViewState['refreshing'],
  PageViewState['stale'],
  PageViewState['note'],
  PageViewState['issues'],
  PageViewState['confirm'],
  PageViewState['expected'],
  PageExpected,
  ViewSource<PageViewState>['get'],
  ViewSource<PageViewState>['subscribe'],
  PageRegionPresenter<PageTextTarget>['show'],
  PageTextTarget['write'],
];

/**
 * Состав типов сокета и ворот во входе `dmg-ui/web-ui` — так же через `tsc`:
 * привязка приложения к серверу сокетов и сокету браузера пишется по ним.
 */
export type WebUiSocketTypes = [
  PageServerSocket['data'],
  PageServerSocket['send'],
  PageServerSocket['close'],
  PageAdmission['token'],
  PageSocketsSpec['host'],
  PageSocketsSpec['logger'],
  PageFramesSpec['guest'],
  PageSocket['send'],
  PageSocket['close'],
  PageSocket['listen'],
  PageSocketEvents['message'],
  PageSocketEvents['closed'],
  PageGateSpec['origins'],
  PageGateSpec['cookie'],
  PageHeaders['get'],
  PageGateRefusal,
];

/**
 * Состав типов переподключения, часов и входящих во входе `dmg-ui/web-ui` —
 * так же через `tsc`: привязка вкладки к сокету и представление входящих
 * пишутся по ним.
 */
export type WebUiReconnectTypes = [
  PageClock['now'],
  PageClock['after'],
  PageReconnectorSpec['sockets'],
  PageReconnectorSpec['clock'],
  PageReconnectorSpec['random'],
  PageReconnectorSpec['faults'],
  PageDialFailure,
  PageInboxEntry['notification'],
  PageInboxEntry['data'],
  PageInboxEntry['links'],
  PageClientSpec['clock'],
  PageClientSpec['reviveSubject'],
];

/**
 * Состав типов компоновки и формы во входе `dmg-ui/web-ui` — так же через
 * `tsc`: объявление размещения экранов, форма области на ядре формы (живая
 * `InputForm` и степпер), условия модели, чип шага и мета отправки пишутся
 * по ним.
 */
export type WebUiLayoutTypes = [
  PagePlacement,
  PagePlacement['screen'],
  PagePlacement['region'],
  PageClientSpec['placements'],
  PageForm,
  PageForm['form'],
  PageForm['stepper'],
  PageFormSet,
  PageFormSet['forms'],
  PageFormSpec['requestIds'],
  PageFormSpec['stepAfter'],
  PageFormSpec['drafts'],
  PageDrafts['owner'],
  DraftStore['lasting'],
  PageBrowserStorageWindow['sessionStorage'],
  StepChip['name'],
  StepChip['label'],
  StepChip['state'],
  StepChip['text'],
  SubmitMeta['requestId'],
  SubmitMeta['expectedVersion'],
];

/**
 * Состав типов истории вкладки во входе `dmg-ui/web-ui` — так же через
 * `tsc`: привязка вкладки к истории браузера и подставная история пишутся по
 * ним.
 */
export type WebUiHistoryTypes = [
  PageHistoryPort['current'],
  PageHistoryPort['push'],
  PageHistoryPort['replace'],
  PageHistoryPort['onTraverse'],
  PageHistoryEntry['url'],
  PageHistoryEntry['record'],
  PageBrowserWindow['history'],
  PageBrowserWindow['location'],
  PageClientSpec['history'],
  PageClientSpec['stepPlace'],
];

/**
 * Состав типов кодека адреса во входе `dmg-ui/web-ui` — так же через `tsc`:
 * привязка вкладки к адресной строке и маршруты приложения пишутся по ним.
 */
export type WebUiUrlTypes = [
  PageUrlsSpec['app'],
  PageUrlsSpec['routes'],
  PageUrlRejection,
  PageRoute['path'],
  PageRoute['entry'],
];

describe('вход dmg-ui/web-ui/testing', () => {
  it('состав — подставные часы и история вкладки', async () => {
    expect(Object.keys(await import('dmg-ui/web-ui/testing')).sort()).toEqual([
      'ManualPageClock',
      'MemoryPageHistory',
    ]);
  });
});

/**
 * Договор модуля страницы — так же через `tsc`: по этим типам продукт пишет
 * свои модули и загрузчики.
 */
export type WebUiModuleTypes = [
  ModuleCode<object>['show'],
  Shown['update'],
  Shown['remove'],
  Shown['ready'],
  ModuleEntry<object>['load'],
  ModuleHolder<object>['open'],
  ModuleGiven['app'],
  ModuleGiven['at'],
  AppGiven['link'],
  ModuleHost['failed'],
  ModulePassport['menu'],
  SlotState['status'],
  ModuleSlotSpec['limitMs'],
  ModulePagesSpec['set'],
  ModulePage['send'],
  ModuleSendOutcome['kind'],
  ModulePages['of'],
  PageForm['key'],
  PageFormModel['source'],
  ModuleRegion['forms'],
  RegionModulesSpec<object>['app'],
  RegionModulesSpec<object>['at'],
  ModuleShellSpec<object>['client'],
  RegionBar['place'],
  PageNotice['since'],
  RegionPlace['kind'],
];
