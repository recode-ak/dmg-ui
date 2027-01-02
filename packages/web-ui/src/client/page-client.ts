import {
  type AnyUseCaseDef,
  CoreErrors,
  err,
  type InputOf,
  type OutputOf,
  ok,
  type Result,
  type SerializedResult,
} from 'dmg-core';
import {
  type ActionOutcome,
  type Address,
  AddressCodec,
  type AddressJson,
  DefText,
  ExitTargets,
  type InstanceView,
  type LocalOutcome,
  type OpenOptions,
  type Refusal,
  RefusalText,
  type RenderContext,
  type ScreenInstance,
  ScreenRuntime,
  UiIds,
  type UnavailableReason,
  type ViewContext,
} from 'dmg-ui';
import * as v from 'valibot';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageLayoutUrls } from '../url/page-layout-urls';
import { PageUrls } from '../url/page-urls';
import type {
  PageExpected,
  PageViewState,
} from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import type { HelloContext, ServerMessage } from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import {
  PAGE_DEFECTS,
  PAGE_FAULTS,
  PAGE_HOME,
  PAGE_LINKED_REGIONS,
  PAGE_NOTES,
  PAGE_REGIONS,
  PAGE_ROOT_REGION,
  PAGE_TRANSIENT_REGIONS,
  PAGE_WRITTEN,
  RENEW_WAIT_MS,
} from './page-client.const';
import type {
  DeferredOpen,
  PageCallOutcome,
  PageClientSpec,
  PageClosableRegion,
  PageInboxEntry,
  PageRegionName,
  PageSameScreen,
  PageSession,
  PageSnapshot,
  SubmitMeta,
} from './page-client.types';
import type { PageClock } from './page-clock.types';
import { deedOf, openedRow } from './page-deed';
import { doubted, interrupted } from './page-doubt';
import { PageHistory } from './page-history';
import type { PageHistoryEntry } from './page-history.types';
import { PageHistoryRecord } from './page-history-record';
import { PageInbox } from './page-inbox';
import { PageLeftActs, unmade } from './page-left-acts';
import type { PageLeftAct, PageLeftPlace } from './page-left-acts.types';
import { PageOverlay } from './page-overlay';
import { PagePlacements } from './page-placements';
import { PageRegions } from './page-regions';
import { PageRenewWait } from './page-renew-wait';
import { seenSame } from './page-seen';
import { PageStepKey } from './page-step-key';
import { PageSystemClock } from './page-system-clock';
import { PageTraces } from './page-traces';
import {
  CONFLICT,
  CONFLICT_FRESH,
  DONE,
  DONE_UNREAD,
  lasting,
  named,
  type PageWords,
  repeatable,
  UNREAD,
} from './page-words';
import type { PageGesture, PageSaid } from './page-words.types';
import { WirePorts } from './wire-ports';

export type {
  PageCallOutcome,
  PageClientSpec,
  PageClosableRegion,
  PageInboxEntry,
  PagePlacement,
  PageRegionName,
  PageSession,
  PageSlotJson,
  PageSnapshot,
} from './page-client.types';
export type { PageLeftAct } from './page-left-acts.types';

/** Снимок вкладки — внешние данные: области берутся как есть, их проверит `restore`. */
const SnapshotJson = v.record(v.string(), v.unknown());

/** Область снимка: адрес — для `loading` до ответа `restore`. */
const SlotAddress = v.object({ address: v.unknown() });

/** Действие области: экземпляр и вход, с которым его исполнить. */
type Act = {
  readonly instance: ScreenInstance;
  /** Открытие области, при котором действие начато. */
  readonly visit: number;
  /** Когда нажато: исход снимает только сказанное раньше. */
  readonly gesture: PageGesture;
  /** Имя строки, которой действие открывает экран (действие без операции). */
  readonly row?: string | undefined;
  readonly action: string;
  readonly input: unknown;
  readonly revision: number;
  readonly confirmed: boolean;
  /** Отправка формы: на несвежем виде сверяются и поля действия. */
  readonly form?: true;
  /** Повтор и версия записи из формы: `requestId` в след вызова, `expectedVersion` в запрос действия. */
  readonly meta?: SubmitMeta;
  /** Ожидаемый итог: показан до ответа (D-UI-84). */
  readonly expected?: PageExpected;
};

/** Экземпляр области для действия или исход `unavailable`, если действовать нельзя. */
type Ready =
  | { readonly instance: ScreenInstance; readonly outcome?: undefined }
  | {
      readonly instance?: undefined;
      readonly outcome: Extract<ActionOutcome, { kind: 'unavailable' }>;
    };

/**
 * Вкладка одной личности — «браузерная» половина: исполнитель экранов здесь,
 * порты — поверх провода (`WirePorts`), сервер не виден. Сигналы — `route`,
 * `submit`, `confirm`, `local`, `openLink`, `retry`; исходы — по таблице
 * политик исходов (гайд `channel-package.md`); состояние области — `source`
 * (D-UI-70). Допущения: из двух открытий в область побеждает последнее
 * начатое; контекст рендера — из `hello` текущего соединения (D-UI-33) и
 * `context` после смены прав (D-UI-239): начатые действия дожидаются, затем
 * области перечитываются. Без
 * связи переход ждёт соединения, действия отключены; после `attach` открытые
 * экземпляры перечитаны восстановлением из снимка (D-UI-74). С портом
 * истории переход — шаг, «Назад» и перезагрузка — путь по записи (D-UI-81).
 * Жест и «Да» показывают ожидаемый итог до ответа; пока он показан, действия
 * области недоступны (D-UI-84). Начатое до ухода с экрана отрабатывает, а о
 * несделанном сказано на том же экране или в `leftActs()`.
 * @see ./page-client.test.ts
 * @see ./page-client-left.test.ts
 */
export class PageClient {
  private readonly spec: PageClientSpec;
  /** Слова о незнакомом адресе: свои приложения или `PAGE_NOTES`. */
  private readonly strayNote: string;
  /** Экран приложения о незнакомом адресе (`notFound.entry`). */
  private readonly strayScreen: Address | undefined;
  /** Текущий конец провода. */
  private end: ClientEnd;
  /** Действующий контекст рендера — у новых экземпляров (`contextOf`). */
  private context: RenderContext;
  /** Сколько раз менялись права: открытое по прежним перечитывается. */
  private renews = 0;
  /** `context`, ждущий начатых действий, — ещё не применён. */
  private renewal: { context: HelloContext; done: Promise<void> } | undefined;
  /** Идущие ожидания действий — их прекращает обрыв. */
  private readonly waits = new Set<PageRenewWait>();
  private readonly clock: PageClock;
  private readonly sessions: ViewCell<PageSession>;
  /** Переходы без связи — по одному на область, ждут `attach`. */
  private readonly deferred = new Map<PageRegionName, DeferredOpen>();
  private readonly runtime: ScreenRuntime;
  private readonly ports: WirePorts;
  private readonly traces: PageTraces;
  private readonly codec: AddressCodec;
  private readonly ids: UiIds;
  private readonly regions: PageRegions;
  /** Что видит человек: область с ожидаемыми итогами поверх (D-UI-84). */
  private readonly overlays = new Map<PageRegionName, PageOverlay>();
  /** Начатые действия экземпляра: действие, вход и подтверждение → промис. */
  private readonly started = new WeakMap<
    ScreenInstance,
    Map<string, Promise<ActionOutcome>>
  >();
  /** Идущие проверки «Проверить» по экземпляру (D-UI-248). */
  private readonly checks = new WeakMap<ScreenInstance, Promise<void>>();
  private readonly notes: PageInbox;
  /** Ушедшие экраны с начатыми действиями: закрываются после исходов. */
  private readonly leaving = new Set<ScreenInstance>();
  private readonly missed: PageLeftActs;
  /**
   * Адрес → имя строки, которой открыли экран: им названо дело карточки в
   * `leftActs()`. Только в памяти вкладки (DEBT-UI-135).
   */
  private readonly opened = new Map<string, string>();
  /**
   * Чтение в долгу у области: действие записало, пока экран читался, или
   * `refresh()` застал вопрос либо действие.
   */
  private readonly owed = new Set<PageRegionName>();
  /**
   * Кто за вкладкой: субъект последнего соединения, где он был. Кончившийся
   * вход его не меняет — вернувшийся тот же человек видит своё.
   */
  private person: string | undefined;
  /**
   * Сколько раз один названный человек сменился другим: исход действия прежнего
   * не называется. Вошедший гость — тот же, кто нажимал.
   */
  private owner = 0;
  /** Адрес входа `start` — куда вкладка возвращается. */
  private readonly start: Address;
  /** Кодек адреса `main` ↔ URL страницы по маршрутам приложения. */
  private readonly urls: PageUrls;
  /** Ссылка с составом областей: `urls` плюс вложенные адреса `PAGE_LINKED_REGIONS`. */
  private readonly layout: PageLayoutUrls;
  /** Записи истории вкладки; без порта истории нет. */
  private readonly history: PageHistory | undefined;
  /** Цели выходов экранов по исходам сторис приложения: решает ядро, клиент исполняет. */
  private readonly targets: ExitTargets;
  /**
   * Заметка выхода корня, ушедшего движением назад (D-UI-104): ставится корню
   * в конце перехода, на который придёт вкладка (`popstate` позже).
   */
  private exitNote: string | undefined;

  /**
   * Приложение другого канала, нет входа `start` или `notFound.entry` —
   * ошибка сборки, бросок;
   * броски маршрутов и невыразимых в URL экранов — от `PageUrls`.
   */
  constructor(spec: PageClientSpec) {
    const { app, routes } = spec;
    if (app.channel !== PAGE_CHANNEL) {
      throw new Error(
        `PageClient: приложение ${app.name} канала ${app.channel}, а не ${PAGE_CHANNEL}`,
      );
    }
    const home = app.entries[PAGE_HOME];
    if (home === undefined) {
      throw new Error(
        `PageClient: у приложения ${app.name} нет входа ${PAGE_HOME}`,
      );
    }
    this.urls = new PageUrls({ app, routes });
    this.layout = new PageLayoutUrls(this.urls, PAGE_LINKED_REGIONS);
    this.ids = new UiIds(app.set);
    this.targets = ExitTargets.of(app);
    this.spec = spec;
    const { entry, note } = spec.notFound ?? {};
    this.strayNote = note ?? PAGE_NOTES.notFound;
    if (entry !== undefined) {
      const own = Object.hasOwn(app.entries, entry)
        ? app.entries[entry]
        : undefined;
      if (own === undefined) {
        throw new Error(
          `PageClient: у приложения ${app.name} нет входа ${entry} (notFound)`,
        );
      }
      this.strayScreen = own.address;
    }
    this.end = spec.end;
    this.start = home.address;
    this.traces = new PageTraces(
      spec.requestIds ?? (() => crypto.randomUUID()),
      PAGE_CHANNEL,
    );
    const first = this.contextOf(spec.end.context);
    this.context = first.context;
    this.sessions = new ViewCell<PageSession>(
      { link: 'online', context: first.wire },
      (error) => this.fault(PAGE_CHANNEL, error),
    );
    this.clock = spec.clock ?? new PageSystemClock();
    this.regions = new PageRegions(
      (node, error) => this.fault(node, error),
      new PagePlacements(this.ids, spec.placements ?? []),
      (instance) => this.left(instance),
      {
        put: (region, address, words) => {
          const place = this.placeOf(region, address);
          if (place) this.missed.carry(place, words, this.regions.now());
        },
        take: (region, address) => this.missed.take(region, address),
      },
    );
    for (const name of PAGE_REGIONS) {
      this.overlays.set(
        name,
        new PageOverlay(
          this.regions.source(name),
          (view, data) => this.expectedData(view, data),
          (node, error) => this.fault(node, error),
        ),
      );
    }
    this.ports = new WirePorts(spec.end, (address) =>
      this.regions.signalled(address),
    );
    this.runtime = new ScreenRuntime({
      set: app.set,
      codes: spec.codes,
      ucs: this.ports,
      refresh: this.ports,
      observer: spec.observer,
      app,
      // Повторы чтения после молчания — по часам клиента (D-UI-250).
      after: (ms, run) => this.clock.after(ms, run),
      ...(spec.faults === undefined ? {} : { faults: spec.faults }),
    });
    this.codec = new AddressCodec(app.set);
    this.notes = new PageInbox({
      ids: this.ids,
      observer: spec.observer,
      traces: this.traces,
      clock: this.clock,
      onFault: (error) => this.fault(PAGE_CHANNEL, error),
    });
    this.missed = new PageLeftActs((error) => this.fault(PAGE_CHANNEL, error));
    this.identify(first.wire, false);
    this.listen(spec.end);
    this.history = this.recorded(spec);
  }

  /**
   * Вызов операции приложения не из показанного экрана (D-UI-238). Сам не
   * повторяет (D-UI-74); после `done` области не перечитываются. Операции нет
   * в приложении, вход не по схеме провода или длиннее предела, сервер не
   * принял строку — дефект, отказ промиса.
   */
  async call<U extends AnyUseCaseDef>(
    uc: U,
    input: InputOf<U>,
    meta?: { readonly requestId?: string },
  ): Promise<PageCallOutcome<U>> {
    const module = this.spec.app.set.app.modules.find((m) =>
      m.useCases.includes(uc),
    );
    if (module === undefined) {
      throw new Error(
        `PageClient: операции ${uc.name} нет в приложении ${this.spec.app.name}`,
      );
    }
    const end = this.ports.current;
    if (end === undefined) return { kind: 'unsent' };
    const requestId = this.traces.requestId(meta?.requestId);
    let serialized: SerializedResult;
    try {
      serialized = await this.ports.call({
        module: module.name,
        uc: uc.name,
        input,
        requestId,
      });
    } catch (error) {
      // Конец сменился или пропал — ответа не будет; на живом конце отказ
      // порта — дефект.
      if (this.ports.current !== end) return { kind: 'unknown', requestId };
      throw error;
    }
    const result = uc.restoreResult(serialized);
    return result.ok
      ? { kind: 'done', value: result.value as OutputOf<U> }
      : {
          kind: 'refused',
          refusal: new RefusalText([]).of(result.error),
          requestId,
        };
  }

  /**
   * Первая загрузка и перезагрузка вкладки: области по текущей записи
   * истории тем же путём, что «Назад» (D-UI-81). Не шаг — начальная запись
   * заменяется. Без порта истории — бросок сборки привязки.
   */
  async boot(): Promise<void> {
    const port = this.spec.history;
    if (port === undefined) throw new Error('PageClient: нет порта истории');
    await this.revisit(port.current());
  }

  /**
   * Новый конец провода того же человека (переподключение); другой человек —
   * новая загрузка страницы, а не новый конец. Живой текущий
   * закрыт первым — вкладка «без связи»; затем отложенные переходы открыты,
   * области прежнего соединения восстановлены из снимка. Промис — когда все
   * отработали; не отклоняется. При работающем `PageReconnector` — сначала
   * `follow(end, …)`, затем `attach`: иначе закрытие прежнего он примет за
   * обрыв и подменит конец своим.
   */
  async attach(end: ClientEnd): Promise<void> {
    if (this.regions.connected) {
      const previous = this.end;
      previous.close();
      this.disconnected(previous);
    }
    this.bind(end);
    // Новый конец оборвался ещё до подписки — вкладка снова без связи.
    if (!this.regions.connected) return;
    const work: Promise<void>[] = [];
    for (const region of PAGE_REGIONS) {
      const deferred = this.deferred.get(region);
      this.deferred.delete(region);
      if (deferred !== undefined) {
        work.push(
          this.load(
            region,
            deferred.ticket,
            deferred.address,
            deferred.json,
          ).then(deferred.resolve, deferred.reject),
        );
      } else if (this.regions.offline(region)) {
        work.push(this.resync(region));
      }
    }
    await Promise.allSettled(work);
  }

  /**
   * Входящие вкладки — источник вида: уведомления по порядку прихода, один
   * объект на всю жизнь вкладки; новое уведомление — новый массив.
   */
  inbox(): ViewSource<readonly PageInboxEntry[]> {
    return this.notes.source;
  }

  /** «Скрыть» запись `inbox()`: повтор того же события её не вернёт. */
  forgetNote(entry: PageInboxEntry): void {
    this.notes.forget(entry);
  }

  /**
   * Несделанное и неизвестное на экранах, с которых человек ушёл, — источник
   * вида, один на всю жизнь вкладки. Строка уходит, когда её экран встаёт в
   * ту же область: слова переезжают в неё.
   */
  leftActs(): ViewSource<readonly PageLeftAct[]> {
    return this.missed.source;
  }

  /** «Открыть» строки `leftActs()`: экран действия в своей области. */
  openLeft(act: PageLeftAct): Promise<void> {
    return this.step(() => this.openJson(act.region, act.address));
  }

  /** «Скрыть» строки `leftActs()`. */
  forgetLeft(act: PageLeftAct): void {
    this.missed.forget(act);
  }

  /**
   * Связь и действующий контекст вкладки — один источник на всю её жизнь:
   * новое значение при обрыве, `attach` и смене прав.
   */
  session(): ViewSource<PageSession> {
    return this.sessions;
  }

  /**
   * URL страницы (путь, строка запроса) → адрес в `main` и области из
   * резервных ключей; неразборчивый — вход `start` с заметкой, без URL и
   * причины в заметке (D-UI-76), или свой экран приложения (`notFound`,
   * D-UI-299); неразборчивое значение области — пуста с заметкой; областей вне
   * ссылки не касается. Открытия параллельно; отказ — только если не
   * загрузился код экрана (первой причиной, после всех). Шаг истории: ссылка
   * внутри страницы; первая загрузка — `boot`.
   */
  route(url: string): Promise<void> {
    return this.step(() => this.routed(url));
  }

  /**
   * Ссылка на текущие области: `main` и области из `PAGE_LINKED_REGIONS`;
   * пустая `main` или невыразимый в URL адрес — `undefined`.
   */
  url(): string | undefined {
    const main = this.addressOf(PAGE_ROOT_REGION);
    if (main === undefined) return undefined;
    const regions: Record<string, Address | undefined> = {};
    for (const name of PAGE_LINKED_REGIONS) {
      regions[name] = this.addressOf(name);
    }
    return this.layout.url(main, regions);
  }

  /** Закрыть `side` или `modal`: пусто без заметки, экземпляр и подписка сняты. */
  close(region: PageClosableRegion): void {
    void this.step(() => this.clear(region));
  }

  /**
   * Форма действия области: все поля разом, один `act`. `revision` — вида,
   * по которому заполнена форма; по умолчанию — текущая.
   */
  async submit(
    region: PageRegionName,
    action: string,
    input: unknown,
    revision?: number,
    meta?: SubmitMeta,
  ): Promise<ActionOutcome> {
    const running = this.pressed(region, action, input);
    if (running !== undefined) return running;
    const ready = this.acting(region);
    if (ready.instance === undefined) return ready.outcome;
    const { instance } = ready;
    return this.act(region, {
      ...this.begun(region, instance, action, input),
      instance,
      action,
      input,
      revision: revision ?? instance.view().revision,
      confirmed: false,
      form: true,
      ...(meta === undefined ? {} : { meta }),
    });
  }

  /**
   * Жест: готовый вход действия, минуя форму (значение варианта, не
   * подпись). Ревизия обязательна — вида, по которому нарисована цель жеста;
   * устаревшая — исход `stale`. Наличие и доступность действия,
   * подтверждение и схему входа проверяет ядро; исход — по общей таблице.
   * Своей версии записи жест не передаёт: её называет режим правки действия
   * (`editing` экрана). `expected` — ожидаемый итог: показан до ответа
   * (D-UI-84).
   */
  async submitInput(
    region: PageRegionName,
    action: string,
    input: unknown,
    revision: number,
    expected?: PageExpected,
  ): Promise<ActionOutcome> {
    const running = this.pressed(region, action, input);
    if (running !== undefined) return running;
    const ready = this.acting(region);
    if (ready.instance === undefined) return ready.outcome;
    return this.act(region, {
      ...this.begun(region, ready.instance, action, input),
      instance: ready.instance,
      action,
      input,
      revision,
      confirmed: false,
      ...(expected === undefined ? {} : { expected }),
    });
  }

  /**
   * «Да» ожидающему подтверждению области: тот же вход с `confirmed: true`;
   * `expected` — ожидаемый итог, показан до ответа (D-UI-84).
   */
  async confirm(
    region: PageRegionName,
    expected?: PageExpected,
  ): Promise<ActionOutcome> {
    const instance = this.regions.instance(region);
    const pending = this.regions.pending(region);
    if (instance === undefined) return this.unavailable(region, 'closed');
    // Раньше `disabled`: второе «Да» с ожидаемым итогом — то же нажатие.
    if (pending !== undefined) {
      const running = this.running(
        instance,
        pending.action,
        pending.input,
        true,
      );
      if (running !== undefined) return running;
    }
    if (
      pending === undefined ||
      this.regions.offline(region) ||
      this.overlay(region).expecting()
    ) {
      return this.unavailable(region, 'disabled');
    }
    return this.act(region, {
      ...this.begun(region, instance, pending.action, pending.input),
      instance,
      action: pending.action,
      input: pending.input,
      revision: pending.revision,
      confirmed: true,
      ...(pending.form === undefined ? {} : { form: pending.form }),
      ...(pending.meta === undefined ? {} : { meta: pending.meta }),
      ...(expected === undefined ? {} : { expected }),
    });
  }

  /**
   * «Отмена» вопроса области: вопроса больше нет, и «Да» на него не ответить.
   * `false` — «Да» уже в пути: действие исполняется, вопрос на месте. Нет
   * вопроса — `true`.
   */
  decline(region: PageRegionName): boolean {
    const instance = this.regions.instance(region);
    const pending = this.regions.pending(region);
    if (instance === undefined || pending === undefined) return true;
    if (this.running(instance, pending.action, pending.input, true)) {
      return false;
    }
    this.regions.declined(region);
    this.readOwed(region);
    return true;
  }

  /** Форма локального действия: новое состояние без вызова на сервер. */
  local(
    region: PageRegionName,
    name: string,
    input: unknown,
  ): Promise<LocalOutcome> {
    return this.choose(region, name, input, this.regions.now());
  }

  /** Выбор, сделанный в `at`: на заменённом экземпляре повторяется с тем же. */
  private async choose(
    region: PageRegionName,
    name: string,
    input: unknown,
    at: number,
  ): Promise<LocalOutcome> {
    const ready = this.ready(region);
    if (ready.instance === undefined) return ready.outcome;
    const { instance } = ready;
    const visit = this.regions.visit(region);
    const outcome = await instance.local({ name, input });
    // Область ушла на другой экран — говорить о выборе нечего.
    if (this.regions.visit(region) !== visit) return outcome;
    switch (outcome.kind) {
      case 'changed':
        this.regions.chosen(region, at);
        break;
      case 'rejected':
        this.regions.chosen(region, at, { issues: outcome.issues });
        break;
      case 'refused':
        this.regions.chosen(region, at, lasting(outcome.refusal.text));
        break;
      case 'unavailable': {
        const current = this.regions.instance(region);
        if (outcome.reason === 'closed' && current !== instance) {
          // Пока выбор ждал очереди, экран прочитан заново. Состояние то же —
          // выбор ложится на него; другое — человек выбрал уже по новому.
          const same =
            JSON.stringify(current?.snapshot().state) ===
            JSON.stringify(instance.snapshot().state);
          return same ? this.choose(region, name, input, at) : outcome;
        }
        this.regions.chosen(region, at, {
          note: PageClient.note(outcome.reason),
          skipped: true,
        });
        break;
      }
      default:
        PageClient.unknown(outcome);
    }
    // Выбор мог снять вопрос, под которым чтение ждало.
    this.readOwed(region);
    return outcome;
  }

  /** Ссылка уведомления (внешние данные) — по размещению экрана; не декодируется — заметка. */
  openLink(address: AddressJson): Promise<void> {
    return this.step(() =>
      this.openJson(this.regions.target(undefined, address.screen), address),
    );
  }

  /**
   * «Повторить»: последний адрес области открывается заново в ней же, даже
   * если экран так и не показан (D-UI-249). Экран тот же: слова о неизвестном
   * исходе и «выполнено» переживают повтор, а исход действия в пути доходит.
   * Не шаг истории. Закрытой области повторять нечего.
   */
  async retry(region: PageRegionName): Promise<void> {
    const address = this.regions.last(region);
    if (address === undefined) return;
    await this.openJson(region, address, this.regions.sameScreen(region));
  }

  /**
   * «Проверить» (D-UI-248): область с признаком `check` читается заново.
   * Прочиталась — свежий экран с «Экран обновлён»; сервис не ответил — прежний
   * экран и набранное на месте, в заметке — почему. Признак остаётся:
   * прочитанное не говорит «не записалось». Второе нажатие, пока идёт чтение, —
   * то же чтение; без признака и пока область перечитывается без нажатия —
   * ничего.
   */
  async check(region: PageRegionName): Promise<void> {
    const instance = this.regions.instance(region);
    if (instance === undefined) return;
    const running = this.checks.get(instance);
    if (running !== undefined) return running;
    const view = instance.view();
    // Прежние данные без сомнения: догоняет сам экземпляр (D-UI-250).
    if (
      view.behind !== undefined &&
      !this.regions.doubted(region) &&
      !this.regions.offline(region)
    ) {
      const caught = instance.catchUp();
      this.regions.signalled(view.address);
      return caught.then(() => instance.settled());
    }
    // Идущее перечитывание не отбирать: по новым правам прочитанное важнее.
    if (!this.regions.doubted(region) || this.regions.refreshing(region)) {
      return;
    }
    const done = this.probe(region, { pressed: true }).finally(() =>
      this.checks.delete(instance),
    );
    this.checks.set(instance, done);
    return done;
  }

  /**
   * Перечитать показанные экраны тем же путём, что по сигналу: те же данные не
   * меняют ничего, чтение без ответа оставляет прежний экран. Пустая, грузящаяся
   * и ждущая связи область не читается. Пока в области стоит вопрос или идёт
   * действие, чтение остаётся в долгу и идёт после них: иначе «Да» ответило бы
   * по ушедшей ревизии. Зовёт страница по возврату человека — клиент о вкладках
   * браузера не знает.
   */
  refresh(): void {
    for (const region of PAGE_REGIONS) {
      if (this.regions.instance(region) === undefined) continue;
      this.owed.add(region);
      this.readOwed(region);
    }
  }

  /** Отдать долг чтения, если его не держат вопрос или действие. */
  private readOwed(region: PageRegionName): void {
    const instance = this.regions.instance(region);
    if (instance === undefined || !this.owed.has(region)) return;
    if (this.regions.pending(region) !== undefined) return;
    if (this.busy(instance).length > 0) return;
    this.owed.delete(region);
    if (instance.view().status === 'refused')
      void this.reopen(region, instance);
    else this.readAgain(region, instance);
  }

  /**
   * Экран в отказе подписок не держит, и чтение как по сигналу его не читает:
   * читается восстановлением. Тот же отказ или молчание — прежний на месте.
   */
  private async reopen(
    region: PageRegionName,
    instance: ScreenInstance,
  ): Promise<void> {
    // Идущее восстановление и есть чтение.
    if (this.regions.offline(region) || this.regions.refreshing(region)) return;
    const end = this.end;
    const ticket = this.regions.resyncing(region);
    const restored = await this.restoreSafely(instance.snapshot());
    const refusal = restored?.view().refusal;
    if (
      this.lost(end) ||
      restored === undefined ||
      (refusal !== undefined &&
        (RefusalText.unanswered(refusal) ||
          JSON.stringify(refusal) === JSON.stringify(instance.view().refusal)))
    ) {
      this.abandon(region, ticket, restored);
    } else {
      this.regions.replace(region, ticket, restored);
    }
  }

  /**
   * Источник состояния области — один объект на всё время жизни вкладки:
   * что видит человек, с ожидаемыми итогами поверх (D-UI-84).
   */
  source(name: PageRegionName): ViewSource<PageViewState> {
    return this.overlay(name);
  }

  /** Текущее состояние области — `source(name).get()`. */
  region(name: PageRegionName): PageViewState {
    return this.overlay(name).get();
  }

  /** Снимок областей с экземпляром в форме JSON. */
  snapshot(): PageSnapshot {
    return this.regions.snapshot();
  }

  /**
   * Восстановление вкладки из снимка (внешние данные): область с
   * декодируемым адресом — `loading` до ответа `restore`; мусор или
   * невосстановленный адрес `main` — вход `start` общим путём перехода (без
   * связи он ждёт соединения); невосстановленная прочая область — пуста.
   * Допущение:
   * `resume` зовётся на живом конце при старте вкладки — начатый до `attach`
   * не перечитывается по новому концу.
   */
  async resume(json: unknown): Promise<void> {
    const parsed = v.safeParse(SnapshotJson, json);
    const slots = parsed.success ? parsed.output : {};
    const tickets = new Map<PageRegionName, number>();
    for (const name of PAGE_REGIONS) {
      const ticket = this.resuming(name, slots[name]);
      if (ticket !== undefined) tickets.set(name, ticket);
    }
    try {
      for (const name of PAGE_REGIONS) {
        const ticket = tickets.get(name);
        const { renews } = this;
        const restored =
          ticket === undefined ? undefined : await this.restore(slots[name]);
        if (ticket !== undefined && restored !== undefined) {
          this.regions.place(name, ticket, restored);
          this.landed(name, restored);
          if (renews !== this.renews) await this.catchUp(name);
        } else if (name === PAGE_ROOT_REGION) {
          await this.open(name, this.start);
        } else if (ticket !== undefined) {
          this.clear(name);
        }
      }
    } catch (error) {
      // Отказ — вызывающему; области снимка в `loading` не остаются.
      for (const [name, ticket] of tickets) {
        this.regions.failed(name, ticket);
      }
      throw error;
    }
  }

  /** Начатое действие того же экземпляра области с тем же входом. */
  private pressed(
    region: PageRegionName,
    action: string,
    input: unknown,
  ): Promise<ActionOutcome> | undefined {
    const instance = this.regions.instance(region);
    return instance === undefined
      ? undefined
      : this.running(instance, action, input, false);
  }

  private running(
    instance: ScreenInstance,
    action: string,
    input: unknown,
    confirmed: boolean,
  ): Promise<ActionOutcome> | undefined {
    const key = PageClient.actionKey(action, input, confirmed);
    return key === undefined ? undefined : this.started.get(instance)?.get(key);
  }

  /** Вход не в JSON (из JS) повторов не склеивает: его отклонит схема. */
  private static actionKey(
    action: string,
    input: unknown,
    confirmed: boolean,
  ): string | undefined {
    try {
      return JSON.stringify([action, input, confirmed]);
    } catch {
      return undefined;
    }
  }

  /** Одно нажатие — одна запись: пока ответа нет, повтор получает этот промис. */
  private act(region: PageRegionName, act: Act): Promise<ActionOutcome> {
    const key = PageClient.actionKey(act.action, act.input, act.confirmed);
    const done = this.perform(region, act);
    if (key === undefined) {
      const read = () => this.readOwed(region);
      done.then(read, read);
      return done;
    }
    let started = this.started.get(act.instance);
    if (started === undefined) {
      started = new Map();
      this.started.set(act.instance, started);
    }
    started.set(key, done);
    const forget = () => {
      this.started.get(act.instance)?.delete(key);
      this.readOwed(region);
    };
    done.then(forget, forget);
    return done;
  }

  /**
   * Действие на экземпляре области. Уход с экрана его не отменяет: исход
   * говорится словами области, пока на ней тот же открытый экран, иначе —
   * `leftBehind`.
   */
  private async perform(
    region: PageRegionName,
    pressed: Act,
  ): Promise<ActionOutcome> {
    const from = { end: this.end, owner: this.owner };
    let act = pressed;
    // Нажатие во время чтения по сигналу сверяется с прочитанным: на ушедшем
    // экране увидеть, что ревизия сменилась, и нажать снова некому.
    if (
      pressed.instance.view().behind !== undefined ||
      this.regions.rereading(region)
    ) {
      const caught = await this.caughtUp(region, pressed, from.owner);
      if ('kind' in caught) {
        if (
          this.regions.visit(region) !== pressed.visit ||
          from.owner !== this.owner
        ) {
          this.leftBehind(region, pressed, caught, from);
        } else if (caught.kind === 'stale') {
          await this.settle(region, pressed, caught);
        }
        return caught;
      }
      act = caught;
    }
    // Сверка экземпляра явная: тот же адрес, открытый заново, начинает с той
    // же ревизии — по ревизии смену экземпляра не отличить.
    const withdraw =
      act.expected === undefined
        ? undefined
        : this.overlay(region).put(
            act.revision,
            act.expected,
            () => this.regions.instance(region) === act.instance,
          );
    let outcome: ActionOutcome;
    try {
      outcome = await act.instance.act({
        action: act.action,
        input: act.input,
        revision: act.revision,
        confirmed: act.confirmed,
        trace: this.traces.next(act.meta?.requestId),
        ...(act.meta?.expectedVersion === undefined
          ? {}
          : { expectedVersion: act.meta.expectedVersion }),
      });
    } finally {
      // Снятие до политики исхода: иначе отказ на миг показал бы итог вместе
      // с заметкой отказа.
      withdraw?.();
    }
    // Экран ушёл из области (переход, очистка) — побеждает последнее начатое.
    // Перечитанный и повторённый — тот же экран: исход его. Исход прежнего
    // человека области не называется.
    if (
      from.owner === this.owner &&
      this.regions.visit(region) === act.visit &&
      !this.quitting(region, act, outcome)
    ) {
      await this.settle(region, act, outcome);
    } else {
      this.leftBehind(region, act, outcome, from);
    }
    return outcome;
  }

  /**
   * Экран закрыт своим выходом и вот-вот сменится: области сказать о действии
   * из очереди нечем — открытие цели слова снимет.
   */
  private quitting(
    region: PageRegionName,
    act: Act,
    outcome: ActionOutcome,
  ): boolean {
    return (
      outcome.kind === 'unavailable' &&
      outcome.reason === 'closed' &&
      this.regions.instance(region) === act.instance
    );
  }

  /**
   * Исход действия с ушедшего экрана. Переход не исполняется; о несделанном
   * сказано: тот же экран стоит в области — в ней, иначе — в `leftActs()`.
   * Удалось — стоящий там же экран перечитан. Прежнему человеку и о действии
   * без операции — ничего.
   */
  private leftBehind(
    region: PageRegionName,
    act: Act,
    outcome: ActionOutcome,
    from: { readonly end: ClientEnd; readonly owner: number },
  ): void {
    // Свой переход экрана очередь за собой не тянет.
    if (outcome.kind === 'moved') act.instance.close();
    if (from.owner !== this.owner) return;
    const { screen, action } = this.declared(act);
    const { deed } = act.gesture;
    if (screen === undefined || action?.uc === undefined) return;
    const said = unmade(outcome, act.gesture.key, this.lost(from.end));
    const { address } = act.instance.view();
    const place = this.placeOf(region, address);
    const now = this.regions.instance(region);
    if (said === undefined) {
      const gesture = { ...act.gesture, done: true };
      if (place) {
        this.missed.settled(place, gesture, undefined, this.regions.now());
      }
      if (this.showingJson(region, address)) {
        this.regions.settled(region, gesture);
      }
      this.freshen(region, act.instance, address);
      return;
    }
    const words = named(
      said.doubt === undefined ? { ...said, ...lasting(said.note) } : said,
      deed ?? action.label,
    );
    // Место, не рисующее слов, отдаст их строкам само.
    if (now && now !== act.instance && this.showingJson(region, address)) {
      this.regions.settled(region, act.gesture, words);
      return;
    }
    if (place) {
      this.missed.settled(place, act.gesture, words, this.regions.now());
    }
  }

  /** Место строк `leftActs()`; экрана в описании нет — `undefined`. */
  private placeOf(
    region: PageRegionName,
    address: AddressJson,
  ): PageLeftPlace | undefined {
    const screen = this.ids.findScreen(address.screen);
    if (screen === undefined) return undefined;
    const row = this.opened.get(JSON.stringify(address));
    const labels = Object.values(this.spec.app.set.actionsOf(screen)).map(
      (action) => action.label,
    );
    // Имя из одной подписи действия — своей строки у дела нет.
    const nameOf = (deed: string) =>
      row !== undefined && labels.includes(deed) ? `${deed} — ${row}` : deed;
    return { region, address, screen: screen.label, nameOf };
  }

  /**
   * Действие с ушедшего экрана удалось, а тот же экран стоит в области другим
   * экземпляром, прочитанным, может быть, до записи, — он читается снова.
   */
  private freshen(
    region: PageRegionName,
    acted: ScreenInstance,
    address: AddressJson,
  ): void {
    if (!this.showingJson(region, address)) return;
    const now = this.regions.instance(region);
    if (now === undefined) this.owed.add(region);
    else if (now !== acted) this.readAgain(region, now);
  }

  /** Ушедший экран: начатые на нём действия отрабатывают, потом он закрыт. */
  private left(instance: ScreenInstance): void {
    const busy = this.busy(instance);
    if (busy.length === 0) {
      instance.close();
      return;
    }
    this.leaving.add(instance);
    void Promise.allSettled(busy).then(() => {
      this.leaving.delete(instance);
      instance.close();
    });
  }

  /**
   * Действие на несвежем или читающемся виде сначала догоняет (D-UI-250):
   * действие на той ревизии, на которой его слать, или исход без вызова.
   * Связь пропала — о действии с операцией сказано «Не выполнено» словами,
   * которые переживают переподключение. Чтение не ответило — как есть, исход
   * скажет сервер. Нажатие по ревизии
   * старее показанной не переносится: ему ответит ядро.
   */
  private async caughtUp(
    region: PageRegionName,
    act: Act,
    owner: number,
  ): Promise<Act | ActionOutcome> {
    const { instance } = act;
    const end = this.end;
    // Увиденное — в миг нажатия: до первого ожидания.
    const seen = instance.view();
    const reading = instance.catchUp();
    this.regions.signalled(seen.address);
    await reading;
    // Сигнал мог прийти во время чтения.
    await instance.settled();
    if (this.lost(end)) return this.cutOff(region, act, owner);
    const fresh = instance.view();
    // Вместо экрана встал отказ — ответит ядро.
    if (fresh.revision === seen.revision || fresh.status !== 'ready') {
      return act;
    }
    if (!seenSame(seen, fresh, act.form ? act.action : undefined)) {
      return { kind: 'stale', revision: fresh.revision };
    }
    return act.revision === seen.revision
      ? { ...act, revision: fresh.revision }
      : act;
  }

  /** Действие не отправлено: связь пропала, пока догоняли. */
  private cutOff(
    region: PageRegionName,
    act: Act,
    owner: number,
  ): ActionOutcome {
    const outcome = { kind: 'unavailable', reason: 'disabled' } as const;
    // Экран сменился — о несделанном скажет `leftBehind`; дело прежнего
    // человека не называется.
    if (this.owner !== owner || this.regions.visit(region) !== act.visit) {
      return outcome;
    }
    if (!this.commands(act)) return this.unavailable(region, 'disabled');
    const skipped = {
      ...lasting(PAGE_NOTES.skipped),
      skipped: true,
    } as const;
    this.regions.settled(region, act.gesture, named(skipped, act.gesture.deed));
    return outcome;
  }

  /** Политика по исходу действия (таблица политик исходов в гайде `channel-package.md`). */
  private async settle(
    region: PageRegionName,
    act: Act,
    outcome: ActionOutcome,
  ): Promise<void> {
    switch (outcome.kind) {
      case 'moved':
        // Шаг — весь переход вместе с очисткой окна: уход из окна на тот же
        // адрес меняет адреса только очисткой, после открытия цели.
        await this.step(() =>
          this.moved(region, act, outcome.address, outcome.note),
        );
        return;
      case 'stayed':
        // Заметка экрана (D-UI-175) — готовый текст ядра заметкой области.
        this.stayed(region, act, outcome.note);
        return;
      case 'exited':
        await this.step(() =>
          this.exited(region, act, outcome.exit, outcome.data),
        );
        return;
      case 'confirm':
        this.regions.settled(region, act.gesture, {
          confirm: {
            action: act.action,
            label: outcome.label,
            description: outcome.description,
            input: act.input,
            revision: act.revision,
            ...(act.form === undefined ? {} : { form: act.form }),
            ...(act.meta === undefined ? {} : { meta: act.meta }),
          },
        });
        return;
      case 'rejected':
        this.regions.settled(region, act.gesture, { issues: outcome.issues });
        return;
      case 'refused': {
        // Конфликт версий: область перечитывается, затем заметка о свежих
        // данных.
        if (outcome.refusal.code === CoreErrors.VERSION_CONFLICT.code) {
          await this.reconcile(region, act);
          return;
        }
        // Обрыв от отказа отличает код: прерванный вызов ядро отдаёт как
        // `SERVER_INTERNAL`, прочее прислал сервер. Пришедший от самого
        // сервера перед обрывом о записи тоже не говорит (D-UI-244).
        // `again` — проверять нечего и при обрыве: слова уже в отказе (D-UI-294).
        if (
          !outcome.refusal.again &&
          this.regions.offline(region) &&
          outcome.refusal.code === CoreErrors.SERVER_INTERNAL.code
        ) {
          this.regions.settled(
            region,
            act.gesture,
            this.commands(act)
              ? named(interrupted(act.gesture.key), act.gesture.deed)
              : { note: PAGE_NOTES.interrupted },
          );
          return;
        }
        // Ключ занят другим входом: прошлая отправка могла записаться, а
        // набранное остаётся в форме — человек сверяется со свежими данными.
        const doubt =
          RefusalText.spent(outcome.refusal) &&
          outcome.refusal.reason === 'input'
            ? doubted(outcome.refusal, false, act.gesture.key)
            : undefined;
        if (doubt !== undefined) {
          this.regions.settled(
            region,
            act.gesture,
            named(doubt, act.gesture.deed),
          );
          if (this.regions.connected) {
            await this.probe(region, { settled: this.own(act) });
          }
          return;
        }
        // Отказ привязан к полю, и вызов из формы: его текст покажет форма у поля.
        // У жеста и кнопки формы нет — текст остаётся заметкой области.
        this.refused(
          region,
          act,
          outcome.refusal,
          outcome.refusal.field !== undefined &&
            act.meta?.requestId !== undefined,
        );
        return;
      }
      case 'stale':
        // Вид уже на перечитанных данных — форма заново по нему.
        this.outdated(region, act);
        return;
      case 'unavailable':
        // Очередь дошла до действия, когда экран уже перечитан заново.
        if (
          outcome.reason === 'closed' &&
          this.regions.instance(region) !== act.instance
        ) {
          this.outdated(region, act);
          return;
        }
        this.regions.settled(region, act.gesture, {
          note: PageClient.note(outcome.reason),
          skipped: true,
        });
        return;
      default:
        PageClient.unknown(outcome);
    }
  }

  /**
   * Начало действия: открытие области, время нажатия, что исполняется и имя
   * дела — по виду нажатия: после удачи строки в списке может уже не быть.
   */
  private begun(
    region: PageRegionName,
    instance: ScreenInstance,
    action: string,
    input: unknown,
  ): Pick<Act, 'visit' | 'gesture' | 'row'> {
    const key = PageClient.actionKey(action, input, false);
    const deed = this.deedOfPress(instance, action, input);
    const view = instance.view();
    const screen = this.ids.findScreen(view.screen);
    const row =
      screen &&
      openedRow(view, this.spec.app.set.actionsOf(screen), action, input);
    return {
      row,
      visit: this.regions.visit(region),
      gesture: { at: this.regions.press(region, instance), key, deed },
    };
  }

  private deedOfPress(
    instance: ScreenInstance,
    action: string,
    input: unknown,
  ): string | undefined {
    const view = instance.view();
    const screen = this.ids.findScreen(view.screen);
    return screen === undefined
      ? undefined
      : deedOf(view, this.spec.app.set.actionsOf(screen), action, input);
  }

  /** После нажатия человек начал в области новое: исход её не сменяет. */
  private overtaken(region: PageRegionName, act: Act): boolean {
    return this.regions.occupied(region, act.gesture.at, act.instance);
  }

  /** Слова исхода, не сменившего экран: заметка, а без неё — «выполнено». */
  private arrived(act: Act, note: string | undefined): PageSaid | undefined {
    if (note !== undefined) return lasting(note);
    return this.commands(act) ? named(DONE, act.gesture.deed) : undefined;
  }

  /** Переход не исполнен: экран на месте, исход сказан словами области. */
  private kept(
    region: PageRegionName,
    act: Act,
    note: string | undefined,
  ): void {
    this.regions.settled(
      region,
      { ...act.gesture, done: true },
      this.arrived(act, note),
    );
  }

  /** Своё действие ещё числится начатым: его исход и разбирается. */
  private own(act: Act): readonly Promise<ActionOutcome>[] {
    const { instance, action, input, confirmed } = act;
    const own = this.running(instance, action, input, confirmed);
    return own === undefined ? [] : [own];
  }

  /**
   * Действие не исполнено: вид уже на перечитанных данных, форма — по нему.
   * У действия с операцией это несделанное дело: оно названо, а слова живут,
   * как у конфликта версий. Экран не прочитан — повторить не на чем.
   */
  private outdated(region: PageRegionName, act: Act): void {
    this.regions.settled(region, act.gesture, {
      ...this.undone(region, act),
      stale: 'revision',
    });
  }

  private undone(region: PageRegionName, act: Act): PageSaid {
    if (!this.commands(act)) {
      return { note: PAGE_NOTES.stale, skipped: true };
    }
    const { deed } = act.gesture;
    if (this.regions.state(region).status !== 'ready') {
      return named({ ...lasting(PAGE_NOTES.skipped), skipped: true }, deed);
    }
    return named({ ...CONFLICT_FRESH, note: PAGE_NOTES.unsavedFresh }, deed);
  }

  /** Слова об удаче: своя заметка, а без неё — если экран не прочитается. */
  private done(act: Act, note: string | undefined): PageSaid | undefined {
    if (note !== undefined) return lasting(note);
    return this.commands(act)
      ? named(DONE_UNREAD, act.gesture.deed)
      : undefined;
  }

  /** У действия есть операция: ему есть что записать. */
  private commands(act: Act): boolean {
    const { action } = this.declared(act);
    return action === undefined || action.uc !== undefined;
  }

  /** Описания экрана действия и самого действия. */
  private declared(act: Act) {
    const screen = this.ids.findScreen(act.instance.view().screen);
    const action =
      screen === undefined
        ? undefined
        : this.spec.app.set.actionsOf(screen)[act.action];
    return { screen, action };
  }

  /**
   * Действие удалось. Ядро перечитало экран само, и отказ этого чтения — не
   * отказ действия: заметка говорит, что оно выполнено (D-UI-248). Показан
   * экран, прочитанный без него (обрыв, замена экземпляра), — говорит сразу.
   */
  private stayed(
    region: PageRegionName,
    act: Act,
    note: string | undefined,
  ): void {
    const gesture = { ...act.gesture, done: true };
    const replaced = this.regions.instance(region) !== act.instance;
    const unread = act.instance.view().status === 'refused';
    let said: PageSaid | undefined;
    if (note !== undefined) {
      said = lasting(note);
    } else if ((replaced || unread) && this.commands(act)) {
      const done = replaced || this.regions.offline(region) ? DONE : UNREAD;
      said = named(done, act.gesture.deed);
    }
    this.regions.settled(region, gesture, said);
  }

  /**
   * Отказ заметкой области; `atField` — его текст показала форма у поля.
   * Действие могло записаться — заметка говорит об этом, и есть что проверить
   * (D-UI-248).
   */
  private refused(
    region: PageRegionName,
    act: Act,
    refusal: Refusal,
    atField: boolean,
  ): void {
    const doubt = this.commands(act)
      ? doubted(refusal, atField, act.gesture.key)
      : undefined;
    const done = RefusalText.spent(refusal) && refusal.reason === 'executed';
    this.regions.settled(
      region,
      { ...act.gesture, done },
      named(doubt, act.gesture.deed) ??
        (atField
          ? undefined
          : refusal.again
            ? repeatable(refusal.text)
            : lasting(refusal.text)),
    );
  }

  /** Конфликт версий: не записано, область перечитывается (D-UI-241). */
  private async reconcile(region: PageRegionName, act: Act): Promise<void> {
    // Поля — вида нажатия: до перечитывания.
    const filled =
      act.form &&
      act.instance.view().actions.find((a) => a.name === act.action)?.fields
        .length;
    this.regions.settled(
      region,
      act.gesture,
      filled ? CONFLICT : named(CONFLICT_FRESH, act.gesture.deed),
    );
    // Без связи читать нечем: область перечитает `attach`.
    if (!this.regions.connected) return;
    await this.waited((wait) => this.reread(region, wait, this.own(act)));
  }

  /**
   * Переход по исходу: цель открыта (с заметкой экрана у области цели —
   * D-UI-175), временная область после шага закрыта. Начатое человеком после
   * нажатия переход не сменяет (D-UI-239): занята цель — она не открывается,
   * занята область действия — не закрывается.
   */
  private async moved(
    region: PageRegionName,
    act: Act,
    address: AddressJson,
    note: string | undefined,
  ): Promise<void> {
    if (act.row !== undefined)
      this.opened.set(JSON.stringify(address), act.row);
    const target = this.regions.target(region, address.screen);
    if (this.overtaken(target, act)) {
      this.kept(region, act, note);
      return;
    }
    // Вопрос о действии закрыт до открытия: код цели может не загрузиться.
    this.regions.settled(region, { ...act.gesture, done: true });
    // Свой переход экрана очередь за собой не тянет.
    if (target === region) act.instance.close();
    const opening = this.openJson(target, address, this.done(act, note));
    const left = target !== region && PAGE_TRANSIENT_REGIONS.includes(region);
    await (left ? this.dismiss(region, act, opening) : opening);
  }

  /**
   * Слой, из которого ушли, закрывается, чем бы ни кончилось открытие цели:
   * действие исполнено, форме в нём делать нечего. Начатое в нём после нажатия
   * слой бережёт.
   */
  private async dismiss(
    region: PageRegionName,
    act: Act,
    opening: Promise<void>,
  ): Promise<void> {
    try {
      await opening;
    } finally {
      if (!this.overtaken(region, act)) {
        // Свой переход экрана очередь за собой не тянет.
        act.instance.close();
        this.clear(region);
      }
    }
  }

  /**
   * Выход сторис: цель решает ядро (`ExitTargets`) по выходу и его `data`,
   * клиент исполняет — назад по истории, вход `start` или адрес в корне; слой
   * закрывается. Адрес по данным выхода не собран — `back` и запись `defect`
   * наблюдателя без данных.
   * Заметка — подпись выхода с подстановками из `data` исхода (D-UI-175).
   * @see D-UI-97
   */
  private async exited(
    region: PageRegionName,
    act: Act,
    exit: string,
    data: unknown,
  ): Promise<void> {
    const screen = act.instance.view().screen;
    const spec = this.ids.findScreen(screen)?.exits[exit];
    // Выход-навигация (`note: false`) — без подписи (D-UI-162); подпись,
    // пустая после подстановки (D-UI-175), — тоже без заметки.
    const filled =
      spec?.note === false
        ? undefined
        : spec === undefined
          ? exit
          : DefText.fill(spec.label, data);
    const note = filled?.trim() === '' ? undefined : filled;
    if (this.overtaken(region, act)) {
      this.kept(region, act, note);
      return;
    }
    if (this.regions.doubted(region)) {
      this.regions.settled(region, { ...act.gesture, done: true });
    }
    const said = this.done(act, note);
    const target = this.targets.find(screen, exit, data);
    if (target.kind === 'back' && target.unresolved === true) {
      this.spec.observer.record({
        kind: 'defect',
        node: screen,
        trace: this.traces.next(),
        text: PAGE_DEFECTS.exitUnresolved,
      });
    }
    if (region !== PAGE_ROOT_REGION) {
      const address =
        target.kind === 'back'
          ? undefined
          : target.kind === 'at'
            ? target.address
            : this.start;
      // Корень уже на цели — не открывается заново: слой закрывается, как
      // при `back`; заметка — у той области, что сменилась.
      if (address === undefined || this.showing(PAGE_ROOT_REGION, address)) {
        this.clear(region, note === undefined ? undefined : lasting(note));
      } else if (this.overtaken(PAGE_ROOT_REGION, act)) {
        this.clear(region, this.arrived(act, note));
      } else {
        const opening = this.open(PAGE_ROOT_REGION, address, said);
        await this.dismiss(region, act, opening);
      }
      return;
    }
    // Движение назад вернуло бы и слои: занятые новым после нажатия — сменённые
    // или с нажатым действием — оно бы стёрло вместе со сказанным в них.
    const layered = PAGE_REGIONS.some((name) => this.overtaken(name, act));
    if (
      target.kind === 'back' &&
      !layered &&
      this.history?.returnable() === true
    ) {
      this.exitNote = note;
      if (!(await this.history.back())) this.exitNote = undefined;
      return;
    }
    await this.open(
      region,
      target.kind === 'at' ? target.address : this.start,
      said,
    );
  }

  /** В области — экран по адресу `address` (в том числе грузящийся). */
  private showing(region: PageRegionName, address: Address): boolean {
    return this.showingJson(region, this.codec.encode(address));
  }

  private showingJson(region: PageRegionName, address: AddressJson): boolean {
    return (
      JSON.stringify(this.regions.state(region).address) ===
      JSON.stringify(address)
    );
  }

  /** Разбор URL и открытия `route` — работа его шага. */
  private async routed(url: string): Promise<void> {
    const parsed = this.layout.parse(url);
    if (!parsed.ok) {
      await this.stray();
      return;
    }
    const { main, regions } = parsed.value;
    const work = [this.open(PAGE_ROOT_REGION, main)];
    for (const name of PAGE_LINKED_REGIONS) {
      const region = regions[name];
      if (region === undefined) continue;
      if (region.ok) work.push(this.open(name, region.value));
      else this.missing(name);
    }
    const settled = await Promise.allSettled(work);
    for (const result of settled) {
      if (result.status === 'rejected') throw result.reason;
    }
  }

  /**
   * Незнакомый URL — в `main`: экран `notFound.entry` без заметки, иначе вход
   * `start` со словами.
   */
  private stray(): Promise<void> {
    return this.strayScreen === undefined
      ? this.open(PAGE_ROOT_REGION, this.start, lasting(this.strayNote))
      : this.open(PAGE_ROOT_REGION, this.strayScreen);
  }

  /** Адрес из внешних данных (исход, ссылка, «Повторить»): не декодирован — заметка. */
  private async openJson(
    region: PageRegionName,
    json: AddressJson,
    said?: PageSaid | PageSameScreen,
  ): Promise<void> {
    const address = this.codec.decode(json);
    if (!address.ok) {
      this.missing(region);
      return;
    }
    await this.open(region, address.value, said);
  }

  /**
   * Прежний экземпляр снят до загрузки; опоздавший экземпляр `place` закроет.
   * Без связи открытие ждёт `attach`: ни кода экрана, ни вызовов. `json` —
   * снимок экземпляра того же адреса: восстановление вместо открытия.
   */
  private open(
    region: PageRegionName,
    address: Address,
    said?: PageSaid | PageSameScreen,
    json?: unknown,
  ): Promise<void> {
    const ticket = this.arriving(region, address, said);
    if (this.regions.connected) {
      return this.load(region, ticket, address, json);
    }
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.deferred.set(region, {
      ticket,
      address,
      ...(json === undefined ? {} : { json }),
      resolve,
      reject,
    });
    return promise;
  }

  /**
   * Загрузка экземпляра открытия с жетоном `ticket` по текущему соединению.
   * Конец сменился, пока экземпляр грузился, — экземпляр помечен, как без
   * связи, и перечитан по текущему. Сравнивается конец, чей контекст взяло
   * открытие, а не конец чтения: чтение могло уйти уже по новому, но вид и
   * проверка действий (`readOnly`, заместитель) — с прежнего `hello`. Права
   * сменились на том же конце — перечитан без пометки «без связи».
   * Снимок `json` не восстановился (ревизия, адрес) — открытие по адресу.
   */
  private async load(
    region: PageRegionName,
    ticket: number,
    address: Address,
    json?: unknown,
  ): Promise<void> {
    const end = this.end;
    const { renews } = this;
    let instance: ScreenInstance;
    try {
      instance =
        (json === undefined ? undefined : await this.restore(json)) ??
        (await this.runtime.open(address, this.options()));
    } catch (error) {
      // Отказ — вызывающему, как раньше; область в `loading` не остаётся.
      this.regions.failed(region, ticket);
      throw error;
    }
    const outdated = end !== this.end;
    this.regions.place(region, ticket, instance, outdated);
    this.landed(region, instance);
    if (!this.regions.connected || this.regions.instance(region) !== instance) {
      return;
    }
    if (outdated) await this.resync(region);
    else if (renews !== this.renews) await this.catchUp(region);
  }

  /**
   * Область снимка до `restore`: адрес декодируется — `loading` и жетон;
   * иначе область пуста, восстанавливать нечего.
   */
  private resuming(region: PageRegionName, json: unknown): number | undefined {
    const address = this.slotAddress(json);
    if (address === undefined) {
      this.clear(region);
      return undefined;
    }
    return this.arriving(region, address);
  }

  /** Начало открытия адреса в области. Возвращает жетон. */
  private arriving(
    region: PageRegionName,
    address: Address,
    said?: PageSaid | PageSameScreen,
  ): number {
    this.displace(region);
    const json = this.codec.encode(address);
    this.owed.delete(region);
    return this.regions.opening(region, json, said);
  }

  /** Экземпляр открытия встал: записанное мимо него читается следом. */
  private landed(region: PageRegionName, instance: ScreenInstance): void {
    if (this.regions.instance(region) !== instance) return;
    this.readOwed(region);
  }

  /**
   * Чтение после чужой для экземпляра записи — тем же путём, что по сигналу
   * (D-UI-253): не ответило — прежний экран на месте, нажатое сначала
   * догоняет. Без связи не нужно: область перечитает `attach`.
   */
  private readAgain(region: PageRegionName, instance: ScreenInstance): void {
    if (this.regions.offline(region)) return;
    const trace = this.traces.next();
    void instance.refresh({
      event: PAGE_WRITTEN,
      eventId: `${PAGE_WRITTEN}:${this.regions.now()}`,
      trace,
    });
    this.regions.signalled(instance.view().address);
  }

  /** Адрес слота снимка (внешние данные); не по форме или не декодируется — `undefined`. */
  private slotAddress(json: unknown): Address | undefined {
    const slot = v.safeParse(SlotAddress, json);
    if (!slot.success) return undefined;
    const address = this.codec.decode(slot.output.address);
    return address.ok ? address.value : undefined;
  }

  /**
   * Переход по записи истории («Назад», «Вперёд», `boot`), D-UI-81: URL
   * главнее записи для `main` и областей ссылки; запись даёт состояние при
   * том же адресе и области вне ссылки; без цели — область закрыта.
   * Неразборчивый URL — по `notFound` (`stray`). Не шаг и не даёт шагам
   * записей; отказ — как `route`.
   */
  private async revisit(entry: PageHistoryEntry): Promise<void> {
    let generation: number | undefined;
    try {
      generation = this.history?.traversing();
      const slots = PageHistoryRecord.read(entry.record);
      const parsed = this.layout.parse(entry.url);
      if (!parsed.ok) {
        for (const name of PAGE_REGIONS) {
          if (name !== PAGE_ROOT_REGION) this.clear(name);
        }
        await this.stray();
        return;
      }
      const { main, regions } = parsed.value;
      const work: Promise<void>[] = [];
      for (const name of PAGE_REGIONS) {
        const named = name === PAGE_ROOT_REGION ? ok(main) : regions[name];
        if (named !== undefined && !named.ok) {
          this.missing(name);
          continue;
        }
        const target = named?.value ?? this.slotAddress(slots[name]);
        if (target === undefined) this.clear(name);
        else work.push(this.reach(name, target, slots[name]));
      }
      const settled = await Promise.allSettled(work);
      for (const result of settled) {
        if (result.status === 'rejected') throw result.reason;
      }
      // Выход корня ушёл назад — заметка у корня, на который вкладка пришла.
      if (this.exitNote !== undefined) {
        this.regions.say(PAGE_ROOT_REGION, lasting(this.exitNote));
      }
    } finally {
      this.exitNote = undefined;
      if (generation !== undefined) this.history?.traversed(generation);
    }
  }

  /**
   * Цель области при переходе по записи. Тот же адрес, что у живой (и
   * грузящейся), — не тронута: список не перечитывается и не теряет выбор.
   * Слот записи того же адреса — восстановление, иначе открытие с начала.
   */
  private reach(
    region: PageRegionName,
    target: Address,
    slot: unknown,
  ): Promise<void> {
    if (this.showing(region, target)) return Promise.resolve();
    const key = JSON.stringify(this.codec.encode(target));
    const recorded = this.slotAddress(slot);
    const same =
      recorded !== undefined &&
      JSON.stringify(this.codec.encode(recorded)) === key;
    return this.open(region, target, undefined, same ? slot : undefined);
  }

  /**
   * Перечитывание области без события: экземпляр восстанавливается из своего
   * снимка по текущему соединению (ядро подписывается раньше чтения), прежний
   * вид виден с `refreshing`. Переход во время восстановления побеждает.
   * Связь пропала посреди чтения — прежний экземпляр на месте (D-UI-241).
   */
  private async resync(region: PageRegionName): Promise<void> {
    const instance = this.regions.instance(region);
    if (instance === undefined) return;
    const end = this.end;
    const snapshot = instance.snapshot();
    const ticket = this.regions.resyncing(region);
    const restored = await this.restoreSafely(snapshot);
    if (this.lost(end)) {
      this.abandon(region, ticket, restored);
    } else if (restored === undefined) {
      this.regions.resyncFailed(region, ticket);
    } else {
      // Восстановление и есть чтение: долг снят, и заведённый, пока шло.
      this.owed.delete(region);
      this.regions.replace(region, ticket, restored);
    }
  }

  /**
   * Мягкое чтение (D-UI-248): как `resync`, но без ответа — сбой, молчание
   * сервиса — прежний экран на месте. Определённый отказ («не найдено», «нет
   * доступа») — ответ, он встаёт вместо экрана. Начатое за это время действие
   * или заданный вопрос главнее: прочитанное не показывается — по нажатию
   * только заданный после него. Экран за это
   * время изменился — чтение заново. `pressed` — читают по нажатию
   * «Проверить»; `settled` — действия, чей исход уже известен.
   */
  private probe(
    region: PageRegionName,
    {
      pressed = false,
      settled = [],
    }: {
      readonly pressed?: boolean;
      readonly settled?: readonly Promise<ActionOutcome>[];
    },
  ): Promise<void> {
    const since = this.regions.now();
    const heard = (words: PageWords) =>
      pressed ? words.pressed(since) : words;
    return this.waited(async (wait) => {
      for (;;) {
        const instance = this.regions.instance(region);
        if (instance === undefined) return;
        const end = this.end;
        const snapshot = instance.snapshot();
        const ticket = this.regions.resyncing(region);
        const restored = await this.restoreSafely(snapshot);
        if (this.lost(end)) {
          this.abandon(region, ticket, restored);
          return;
        }
        if (
          this.busy(instance).some((act) => !settled.includes(act)) ||
          (pressed
            ? this.regions.asked(region, since)
            : this.regions.pending(region) !== undefined)
        ) {
          this.abandon(region, ticket, restored);
          return;
        }
        const refusal = restored?.view().refusal;
        if (
          restored === undefined ||
          (refusal !== undefined && RefusalText.unanswered(refusal))
        ) {
          restored?.close();
          const why = refusal?.text ?? PAGE_NOTES.failed;
          this.regions.resyncAborted(region, ticket, (words) =>
            heard(words).unchecked(since, this.regions.now(), why),
          );
          return;
        }
        const moved =
          JSON.stringify(instance.snapshot()) !== JSON.stringify(snapshot);
        // Прочитанное до этих перемен показать нельзя: выбор пропал бы.
        // Отказ приложения выбора не бережёт — он встаёт вместо экрана.
        if (moved && refusal === undefined) {
          restored.close();
          if (this.regions.instance(region) !== instance) return;
          if (!wait.over) continue;
          this.regions.resyncAborted(region, ticket, (words) =>
            heard(words).unchecked(since, this.regions.now()),
          );
          return;
        }
        this.owed.delete(region);
        this.regions.replace(region, ticket, restored, (words) =>
          pressed ? words.checked(since, this.regions.now()) : words,
        );
        return;
      }
    });
  }

  /** Связь, по которой начато чтение, пропала или сменилась. */
  private lost(end: ClientEnd): boolean {
    return end !== this.end || !this.regions.connected;
  }

  /** Прочитанное не показывается: связь пропала или человек уже действует. */
  private abandon(
    region: PageRegionName,
    ticket: number,
    restored: ScreenInstance | undefined,
  ): void {
    restored?.close();
    this.regions.resyncAborted(region, ticket);
  }

  /**
   * Новые права вкладки: сначала начатые действия (до `RENEW_WAIT_MS`), потом
   * контекст и перечитывание областей. Второй `context` во время ожидания
   * заменяет первый, срок прежний. Обрыв отменяет смену: права придут в новом
   * `hello`, перечитает `attach`.
   */
  private renew(context: HelloContext): Promise<void> {
    if (this.renewal !== undefined) {
      this.renewal.context = context;
      return this.renewal.done;
    }
    const renewal = { context, done: Promise.resolve() };
    this.renewal = renewal;
    renewal.done = this.waited(async (wait) => {
      await this.quiet(wait);
      if (wait.broken) return;
      this.renewal = undefined;
      this.apply(renewal.context);
      await Promise.all(PAGE_REGIONS.map((name) => this.reread(name, wait)));
    });
    return renewal.done;
  }

  /** Перечитать одну область, открытую по прежним правам. */
  private catchUp(region: PageRegionName): Promise<void> {
    return this.waited((wait) => this.reread(region, wait));
  }

  private async waited(
    work: (wait: PageRenewWait) => Promise<void>,
  ): Promise<void> {
    const wait = new PageRenewWait(this.clock, RENEW_WAIT_MS);
    this.waits.add(wait);
    try {
      await work(wait);
    } finally {
      wait.cancel();
      this.waits.delete(wait);
    }
  }

  /** Дождаться начатых действий всех областей или конца ожидания. */
  private async quiet(wait: PageRenewWait): Promise<void> {
    while (!wait.over) {
      const busy = PAGE_REGIONS.flatMap((name) =>
        this.busy(this.regions.instance(name)),
      );
      if (busy.length === 0) return;
      await wait.all(busy);
    }
  }

  private busy(instance: ScreenInstance | undefined): Promise<ActionOutcome>[] {
    if (instance === undefined) return [];
    return [...(this.started.get(instance)?.values() ?? [])];
  }

  private apply(wire: HelloContext): void {
    const next = this.contextOf(wire);
    this.context = next.context;
    this.identify(next.wire, false);
    this.renews += 1;
    this.publish(this.sessions.get().link, next.wire);
  }

  /**
   * Пришёл человек или сменился — прежние несделанное и уведомления не его.
   * Сменился — не его и слова областей; гость, который вошёл, свои видит.
   * `fresh` — новое соединение: на нём субъект с другими ролями — другой
   * человек, на прежнем — тот же.
   */
  private identify({ subject }: HelloContext, fresh: boolean): void {
    if (subject === undefined) return;
    const person = JSON.stringify(subject);
    const arrived = this.person === undefined;
    const changed = !arrived && fresh && this.person !== person;
    this.person = person;
    if (!arrived && !changed) return;
    this.missed.clear();
    this.opened.clear();
    this.notes.clear();
    if (!changed) return;
    this.exitNote = undefined;
    this.owner += 1;
    this.regions.forget();
  }

  /** Новое значение `session()` — только когда что-то сменилось. */
  private publish(
    link: PageSession['link'],
    context: HelloContext = this.sessions.get().context,
  ): void {
    const next: PageSession = { link, context };
    if (JSON.stringify(next) !== JSON.stringify(this.sessions.get())) {
      this.sessions.set(next);
    }
  }

  /**
   * Перечитывание области по новым правам: как `resync`, но заметка и
   * замечания остаются, а вопрос подтверждения снят. Начатое во время чтения
   * действие или смена состояния — восстановленный закрыт, чтение заново,
   * пока не вышел срок; не дождались действия — мимолётная заметка, что итог
   * будет виден позже: исход придёт словами области, пока она открыта та же.
   */
  private async reread(
    region: PageRegionName,
    wait: PageRenewWait,
    own?: readonly Promise<ActionOutcome>[],
  ): Promise<void> {
    for (;;) {
      const instance = this.regions.instance(region);
      if (instance === undefined) return;
      const end = this.end;
      const snapshot = instance.snapshot();
      const ticket = this.regions.resyncing(region);
      const restored = await this.restoreSafely(snapshot);
      if (this.lost(end)) {
        this.abandon(region, ticket, restored);
        return;
      }
      if (restored === undefined) {
        this.regions.resyncFailed(region, ticket);
        return;
      }
      const busy = this.busy(instance);
      const moved =
        JSON.stringify(instance.snapshot()) !== JSON.stringify(snapshot);
      if (!wait.over && ((own === undefined && busy.length > 0) || moved)) {
        restored.close();
        if (own === undefined) await wait.all(busy);
        // Переход увёл область: новый экран открыт уже по новым правам.
        if (this.regions.instance(region) !== instance) return;
        continue;
      }
      this.owed.delete(region);
      const late = busy.some((act) => !own?.includes(act));
      const at = this.regions.now();
      this.regions.replace(region, ticket, restored, (words) =>
        late
          ? words.say({ at, passing: true, note: PAGE_NOTES.pending })
          : words,
      );
      return;
    }
  }

  /** Отложенный переход области вытеснен новым открытием или очисткой — его промис разрешён. */
  private displace(region: PageRegionName): void {
    const deferred = this.deferred.get(region);
    this.deferred.delete(region);
    deferred?.resolve();
  }

  /**
   * Неразборчивый адрес: прежний экран закрывается, потом встаёт «такой
   * страницы нет». Одной публикацией это не отличить от выхода экрана с
   * заметкой, и каркас закрыл бы область молча.
   */
  private missing(region: PageRegionName): void {
    this.clear(region);
    this.regions.say(region, lasting(this.strayNote));
  }

  /** Область пуста со словами; отложенный переход в неё вытеснен. */
  private clear(region: PageRegionName, said?: PageSaid): void {
    this.displace(region);
    this.regions.clear(region, said);
  }

  /**
   * Конец провода — текущим: порты на него, связь есть, сообщения и обрыв
   * сверяются с текущим концом. Порядок: порты раньше клиента — обрыв
   * отказывает вызовы до пометки областей.
   */
  private bind(end: ClientEnd): void {
    this.end = end;
    const next = this.contextOf(end.context);
    this.context = next.context;
    this.identify(next.wire, true);
    this.ports.attach(end);
    this.regions.connect();
    this.missed.link(true, this.regions.now());
    this.publish('online', next.wire);
    this.listen(end);
  }

  /** Подписка на сообщения и обрыв конца: прежний конец после смены — без действия. */
  private listen(end: ClientEnd): void {
    end.onMessage((message) =>
      end === this.end && this.regions.connected
        ? this.receive(message)
        : Promise.resolve(),
    );
    end.onBreak(() => this.disconnected(end));
  }

  /** Обрыв текущего конца: области — «без связи»; повтор и прежний конец — без действия. */
  private disconnected(end: ClientEnd): void {
    if (end !== this.end || !this.regions.connected) return;
    this.regions.disconnect();
    this.missed.link(false, this.regions.now());
    // Очередь ушедших экранов по новому соединению не уходит.
    for (const instance of this.leaving) instance.close();
    this.renewal = undefined;
    for (const wait of this.waits) wait.break();
    this.publish('offline');
  }

  /**
   * `restore` для перечитывания: неудача — `undefined` и запись в `faults`
   * без данных (бросок мог нести снимок экземпляра).
   */
  private async restoreSafely(
    json: unknown,
  ): Promise<ScreenInstance | undefined> {
    let restored: ScreenInstance | undefined;
    try {
      restored = await this.restore(json);
    } catch {
      // Код экрана не загрузился — как отказ открытия (D-UI-70).
      restored = undefined;
    }
    if (restored === undefined) {
      this.fault(PAGE_CHANNEL, new Error(PAGE_FAULTS.resync));
    }
    return restored;
  }

  private async restore(json: unknown): Promise<ScreenInstance | undefined> {
    const restored = await this.runtime.restore(json, this.options());
    return restored.ok ? restored.value : undefined;
  }

  /**
   * Сообщение сервера вкладке с промисом реакции, который ждёт провод в
   * памяти (D-UI-71). Сообщение уходит в порты, во входящие или никуда;
   * промис разрешается, когда экземпляры областей отработали реакцию
   * (`idle()`).
   */
  private receive(message: ServerMessage): Promise<void> {
    switch (message.kind) {
      case 'result':
      case 'signal':
      case 'watch-refused':
      case 'refused':
        this.ports.receive(message);
        return this.idle();
      case 'notification':
        this.notes.receive(message);
        return this.idle();
      // `pong` конец сокета клиенту не отдаёт; свой конец мог бы.
      case 'pong':
      case 'hello':
        // Контекст пришёл при соединении; повтор вид не меняет (D-UI-33).
        return this.idle();
      case 'context':
        return this.renew(message.context).then(() => this.idle());
      default:
        return PageClient.unknown(message);
    }
  }

  /** Экземпляры всех областей завершили работу (D-UI-49); не отклоняется. */
  private async idle(): Promise<void> {
    await Promise.allSettled(
      PAGE_REGIONS.map((name) => this.regions.instance(name)?.settled()),
    );
  }

  /**
   * Экземпляр области для действия формы или жеста; нет экземпляра или данные
   * с прежнего соединения — исход `unavailable` (с заметкой области).
   */
  private ready(region: PageRegionName): Ready {
    const instance = this.regions.instance(region);
    if (instance === undefined) {
      return { outcome: this.unavailable(region, 'closed') };
    }
    if (this.regions.offline(region)) {
      return { outcome: this.unavailable(region, 'disabled') };
    }
    return { instance };
  }

  /**
   * Экземпляр области для действия на сервер: как `ready`, и пока показан
   * ожидаемый итог — `unavailable: 'disabled'` (D-UI-84). Локальных
   * действий это не касается: они без ревизии и на сервер не идут.
   */
  private acting(region: PageRegionName): Ready {
    const ready = this.ready(region);
    if (ready.instance !== undefined && this.overlay(region).expecting()) {
      return { outcome: this.unavailable(region, 'disabled') };
    }
    return ready;
  }

  /** Наложение ожидаемых итогов области. */
  private overlay(name: PageRegionName): PageOverlay {
    const overlay = this.overlays.get(name);
    if (overlay === undefined) {
      throw new Error(`PageClient: нет области ${name}`);
    }
    return overlay;
  }

  /**
   * Ожидаемый итог — по схеме данных экрана: в вид идёт её выход, потому что
   * представление приводит данные к типу экрана без проверки.
   */
  private expectedData(
    view: InstanceView,
    data: unknown,
  ): Result<unknown, void> {
    const schema = this.ids.findScreen(view.screen)?.data;
    if (schema === undefined) return err(undefined);
    const parsed = v.safeParse(schema, data);
    return parsed.success ? ok(parsed.output) : err(undefined);
  }

  /** Адрес области как `Address`; пустая область — `undefined`. */
  private addressOf(region: PageRegionName): Address | undefined {
    const json = this.regions.state(region).address;
    if (json === undefined) return undefined;
    const address = this.codec.decode(json);
    return address.ok ? address.value : undefined;
  }

  /**
   * Действия нет: исход `unavailable` без исполнителя и заметка области;
   * у области в `loading` отметки открытия остаются — они для нового экрана.
   */
  private unavailable(
    region: PageRegionName,
    reason: UnavailableReason,
  ): Extract<ActionOutcome, { kind: 'unavailable' }> {
    if (this.regions.state(region).status !== 'loading') {
      const note = PageClient.note(reason);
      this.regions.say(region, { note, passing: true });
    }
    return { kind: 'unavailable', reason };
  }

  /** Работа перехода — шагом истории, если порт задан; без порта — как есть. */
  private step(work: () => Promise<void> | void): Promise<void> {
    return this.history?.step(work) ?? Promise.resolve(work());
  }

  /**
   * История поверх порта сборки: подписка на три области и на переходы по
   * записи. Сбой порта — в `faults` фиксированным текстом: бросок браузера
   * несёт URL с параметрами людей.
   */
  private recorded(spec: PageClientSpec): PageHistory | undefined {
    const port = spec.history;
    if (port === undefined) return undefined;
    const steps = PageStepKey.of(spec.stepPlace, () =>
      this.fault(PAGE_CHANNEL, new Error(PAGE_FAULTS.step)),
    );
    const history = new PageHistory(
      port,
      {
        url: () => this.url(),
        snapshot: () => this.snapshot(),
        places: () => this.places(),
        place: () => {
          const address = this.regions.state(PAGE_ROOT_REGION).address;
          return address === undefined ? undefined : steps.key(address);
        },
        loading: () =>
          PAGE_REGIONS.some(
            (name) => this.regions.state(name).status === 'loading',
          ),
      },
      () => this.fault(PAGE_CHANNEL, new Error(PAGE_FAULTS.history)),
    );
    for (const name of PAGE_REGIONS) {
      this.regions.source(name).subscribe(() => history.changed());
    }
    // Отказ перехода по записи ловить некому (его начал браузер): в
    // диагностику как есть — это отказ загрузки кода экрана.
    port.onTraverse((entry) =>
      this.revisit(entry).catch((error: unknown) =>
        this.fault(PAGE_CHANNEL, error),
      ),
    );
    return history;
  }

  /** Адрес каждой непустой области JSON-строкой, в том числе грузящейся. */
  private places(): Record<string, string> {
    const places: Record<string, string> = {};
    for (const name of PAGE_REGIONS) {
      const address = this.regions.state(name).address;
      if (address !== undefined) places[name] = JSON.stringify(address);
    }
    return places;
  }

  /** Бросок слушателя ячейки области — в точку диагностики; её бросок гасится. */
  private fault(node: string, error: unknown): void {
    try {
      this.spec.faults?.({ node, trace: this.traces.next(), error });
    } catch {
      // Диагностика не рвёт сигнал вкладки: сообщить о её сбое некуда.
    }
  }

  private options(): OpenOptions {
    return { context: this.context, trace: this.traces.next() };
  }

  /**
   * Контекст с провода: место и признаки, субъект — `reviveSubject` проекта
   * из JSON (один раз на `hello` и `context`). Бросок восстановления — без
   * субъекта, в `wire` тоже, и запись в `faults` фиксированным текстом:
   * значения провода в диагностику не идут (ERR-07).
   */
  private contextOf(wire: HelloContext): {
    readonly context: RenderContext;
    readonly wire: HelloContext;
  } {
    const { locale, timeZone, delegate, readOnly, subject } = wire;
    const view: ViewContext = { locale, timeZone, delegate, readOnly };
    const revive = this.spec.reviveSubject;
    if (subject === undefined || revive === undefined) {
      return { context: view, wire };
    }
    try {
      return { context: { ...view, subject: revive(subject) }, wire };
    } catch {
      this.fault(PAGE_CHANNEL, new Error(PAGE_FAULTS.subject));
      return { context: view, wire: view };
    }
  }

  private static note(reason: UnavailableReason): string {
    switch (reason) {
      case 'unknown':
      case 'disabled':
        return PAGE_NOTES.unavailable;
      case 'readOnly':
        return PAGE_NOTES.readOnly;
      case 'closed':
        return PAGE_NOTES.closed;
      default:
        return PageClient.unknown(reason);
    }
  }

  /** Значение, которого не знает `switch` (новое в ядре), — дефект канала, бросок (ERR-06). */
  private static unknown(value: never): never {
    throw new Error(
      `PageClient: неизвестное значение ${JSON.stringify(value)}`,
    );
  }
}
