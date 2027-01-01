import { AddressCodec, type AddressJson, AppScreens, UiIds } from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type {
  PageClientSpec,
  PageRegionName,
  PageSession,
} from '../client/page-client.types';
import type { PageLeftAct } from '../client/page-left-acts.types';
import { PageUrls } from '../url/page-urls';
import type { PageNotes } from '../view/page-notes';
import type { PageViewState } from '../view/page-view-state.types';
import type { ViewSource } from '../view/view-source.types';
import type { AppGiven, ModuleEntry, ModuleSlotGiven } from './module.types';
import type { ModuleSlot } from './module-slot';
import { RegionModules } from './region-modules';
import { type RegionPlace, regionPlace } from './region-place';
import { type ShellNote, ShellNotes } from './shell-notes';
import { shellTime } from './shell-time';

/** Полоса над областью: закрыть и что стоит на её месте. */
export type RegionBar = {
  readonly region: PageRegionName;
  readonly open: boolean;
  readonly closable: boolean;
  /** Область впереди: на узком экране соседняя не видна. */
  readonly front: boolean;
  readonly place: RegionPlace;
  /**
   * Прежнего экрана в месте нет — `main` ещё не показана или чтение прервано:
   * очертания без задержки, как в заготовке.
   */
  readonly first: boolean;
  /** Путь экрана области; нет адреса — нет и пути. */
  readonly href: string | undefined;
};

/** Полосы над страницей: связь, вход, новый выпуск и несделанное. */
export type PageNotice = {
  readonly link: AppGiven['link'];
  readonly outdated: boolean;
  /** Связи нет: время, на которое показаны данные, — «19:05». */
  readonly since?: string;
  /** Несделанное на экранах, с которых человек ушёл (`PageClient.leftActs`). */
  readonly leftActs: readonly PageLeftAct[];
  /** Уведомления вкладки (`PageClient.inbox`), старые впереди. */
  readonly notes: readonly ShellNote[];
};

/**
 * Что даёт каркасу приложение страниц: то же описание, маршруты и
 * размещения, что у `PageClient`, клиент, входы модулей и среда.
 */
export type ModuleShellSpec<Target> = Pick<
  PageClientSpec,
  'app' | 'routes' | 'placements'
> & {
  readonly client: Pick<
    PageClient,
    | 'route'
    | 'openLink'
    | 'retry'
    | 'close'
    | 'source'
    | 'session'
    | 'leftActs'
    | 'openLeft'
    | 'forgetLeft'
    | 'inbox'
    | 'forgetNote'
  >;
  readonly entries: readonly ModuleEntry<Target>[];
  /** Слова уведомлений — отдельным куском; зовётся раз. */
  notes(): Promise<PageNotes>;
  /** Часы страницы, мс. */
  readonly now: () => number;
  /** Тема системы. */
  readonly theme: ViewSource<AppGiven['theme']>;
  /** Сбой перехода или модуля: только факт и имя раздела, без данных. */
  fault(module?: string): void;
};

const REGIONS: readonly PageRegionName[] = ['main', 'side', 'modal'];

/**
 * Правила каркаса: переходы, данное модулям, полосы областей. Разметку и
 * фокус держит приложение; узел модуля — параметр типа.
 * @see ./module-shell.test.ts
 */
export class ModuleShell<Target> {
  private readonly urls: PageUrls;
  private readonly codec: AddressCodec;
  /** `id` экранов приложения. */
  private readonly screens: ReadonlySet<string>;
  /** Показ без модуля, о котором уже сказано, — по областям. */
  private readonly told = new Map<PageRegionName, string>();
  /** Сколько раз сказано `fault(модуль)`. */
  private gaps = 0;
  /** Области, где не открылся такой экран: адреса в состоянии уже нет. */
  private readonly gone = new Set<PageRegionName>();

  /** Данное приложения модулям — из связи и контекста клиента. */
  readonly app: ViewSource<AppGiven>;

  private readonly notes: ShellNotes;

  private signedOut = false;
  private released = false;
  /** Область, экран в которой открыли последним. */
  private front: PageRegionName = 'main';
  /** Когда пропала связь — «19:05»; есть связь — пусто. */
  private since: string | undefined;
  private shown = false;
  /** Соседние области, экран в которых был показан и ушёл с заметкой. */
  private readonly left = new Set<PageRegionName>();
  /** Кто ждёт перемен самого каркаса: конец входа и новый выпуск. */
  private readonly own = new Set<() => void>();

  constructor(private readonly spec: ModuleShellSpec<Target>) {
    this.urls = new PageUrls({ app: spec.app, routes: spec.routes ?? [] });
    this.codec = new AddressCodec(spec.app.set);
    const ids = new UiIds(spec.app.set);
    this.screens = new Set(
      AppScreens.of(spec.app).map((screen) => ids.screen(screen)),
    );
    this.notes = new ShellNotes({
      app: spec.app,
      client: spec.client,
      now: spec.now,
      load: () => spec.notes(),
      fault: () => spec.fault(),
    });
    // Раньше слушателей полос: им — уже с новой областью впереди.
    for (const region of REGIONS) this.track(region);
    this.trackOutage();
    this.app = {
      get: () => this.appOf(spec.client.session().get()),
      subscribe: (listener) => {
        const tell = () => listener(this.app.get());
        const stop = spec.client.session().subscribe(tell);
        // Новый выпуск данного модулей не меняет: им — только конец входа.
        let heard = this.signedOut;
        const own = () => {
          if (heard === this.signedOut) return;
          heard = this.signedOut;
          tell();
        };
        this.own.add(own);
        let theme = spec.theme.get();
        const stopTheme = spec.theme.subscribe((next) => {
          if (next === theme) return;
          theme = next;
          tell();
        });
        return () => {
          stop();
          stopTheme();
          this.own.delete(own);
        };
      },
    };
  }

  /** Когда связь пропала: раз за обрыв, при связи — ничего. */
  private trackOutage(): void {
    this.spec.client.session().subscribe(({ link, context }) => {
      if (link !== 'offline') this.since = undefined;
      else this.since ??= shellTime(context, this.spec.now());
    });
  }

  private track(region: PageRegionName): void {
    let before: PageViewState | undefined;
    this.spec.client.source(region).subscribe((state) => {
      if (region === 'main' && state.status === 'ready') {
        this.shown = true;
        this.notes.prepare();
      }
      this.trackAbsent(region, before, state);
      this.trackLeft(region, before, state);
      if (region === 'modal') {
        before = state;
        return;
      }
      if (ModuleShell.opened(before, state)) this.front = region;
      else if (region === 'side' && state.status === 'empty') {
        // Слово вместо экрана (нет такой, не открылось) тоже впереди — раз,
        // когда встало; повтор той же заметки переднюю область не меняет.
        if (state.note === undefined || this.left.has(region)) {
          this.front = 'main';
        } else if (before?.status !== 'empty' || before.note === undefined) {
          this.front = region;
        }
      }
      before = state;
    });
  }

  /**
   * Имя модуля, если экран области показать нечем: его нет в приложении или
   * нет входа его модуля. Пустая область без отказа открытия — не экран.
   */
  private absent(state: PageViewState): string | undefined {
    const { address, status, failed } = state;
    if (address === undefined || (status === 'empty' && !failed)) return;
    const module = address.screen.split('/')[1] ?? '';
    const known =
      this.screens.has(address.screen) &&
      this.spec.entries.some((entry) => entry.passport.name === module);
    return known ? undefined : module;
  }

  /** Пробел состава — в журнал, раз на показ, а не на перерисовку. */
  private trackAbsent(
    region: PageRegionName,
    before: PageViewState | undefined,
    state: PageViewState,
  ): void {
    // Кода невзятого модуля нет — открытие кончается отказом без адреса.
    if (state.status !== 'empty' || !state.failed) this.gone.delete(region);
    else if (before !== undefined && this.absent(before) !== undefined) {
      this.gone.add(region);
    }
    const module = this.absent(state);
    if (module === undefined) {
      this.told.delete(region);
      return;
    }
    if (ModuleShell.opened(before, state)) this.told.delete(region);
    const shown = JSON.stringify(state.address);
    if (this.told.get(region) === shown) return;
    this.told.set(region, shown);
    this.gaps += 1;
    this.spec.fault(module);
  }

  /**
   * Пусто с заметкой сразу после показанного экрана — он завершился, если
   * область не говорит, что экран не открылся (`failed`). Показанный — и отказ.
   */
  private trackLeft(
    region: PageRegionName,
    before: PageViewState | undefined,
    state: PageViewState,
  ): void {
    if (region === 'main') return;
    if (state.status !== 'empty' || state.note === undefined) {
      this.left.delete(region);
      return;
    }
    const shown = before?.status === 'ready' || before?.status === 'refused';
    if (shown && !state.failed) this.left.add(region);
  }

  /**
   * Новое открытие в области: `loading` ставит только оно, в том числе того же
   * адреса. Обрыв связи публикует ту же загрузку заново, но с пометкой.
   */
  private static opened(
    before: PageViewState | undefined,
    state: PageViewState,
  ): boolean {
    if (state === before || state.status !== 'loading') return false;
    return before?.status !== 'loading' || before.stale === state.stale;
  }

  notice(): PageNotice {
    const { link } = this.app.get();
    return {
      link,
      outdated: this.released,
      leftActs: this.spec.client.leftActs().get(),
      notes: this.notes.list,
      // Пока ни один экран не прочитан, данных нет — и времени у них тоже.
      ...(link === 'offline' && this.shown && this.since !== undefined
        ? { since: this.since }
        : {}),
    };
  }

  /** Полоса — сейчас и на каждую смену. */
  watchNotice(listener: (notice: PageNotice) => void): () => void {
    const tell = () => listener(this.notice());
    const stop = this.spec.client.session().subscribe(tell);
    // Подписка отдаёт значение сразу — о нём полоса уже сказана.
    let acts = this.spec.client.leftActs().get();
    const stopActs = this.spec.client.leftActs().subscribe((next) => {
      if (next === acts) return;
      acts = next;
      tell();
    });
    const stopNotes = this.notes.watch(tell);
    this.own.add(tell);
    return () => {
      stop();
      stopActs();
      stopNotes();
      this.own.delete(tell);
    };
  }

  /** Вход кончился: модули и полоса узнают, соединяться больше нечем. */
  readonly signOut = (): void => {
    this.signedOut = true;
    this.changed();
  };

  /** Вышел новый выпуск. */
  readonly outdated = (): void => {
    this.released = true;
    this.changed();
  };

  private changed(): void {
    for (const listener of this.own) listener();
  }

  private appOf({ link, context }: PageSession): AppGiven {
    const { locale, timeZone, readOnly, delegate, subject } = context;
    return {
      locale,
      timeZone,
      theme: this.spec.theme.get(),
      link: this.signedOut ? 'signed-out' : link,
      readOnly,
      own: { delegate, ...(subject === undefined ? {} : { subject }) },
    };
  }

  readonly fault = (module?: string): void => this.spec.fault(module);

  /** Переход по адресу страницы: экран с размещением — в свою область. */
  readonly follow = async (href: string): Promise<void> => {
    const address = this.urls.parse(href);
    const placed =
      address.ok &&
      (this.spec.placements ?? []).some(
        (placement) => placement.screen === address.value.screen,
      );
    try {
      await (address.ok && placed
        ? this.spec.client.openLink(this.codec.encode(address.value))
        : this.spec.client.route(href));
    } catch {
      this.spec.fault();
    }
  };

  /**
   * «Повторить»: последний адрес области открывается заново в ней же. Ответ —
   * область к концу чтения не ушла на другой экран.
   */
  readonly retry = async (region: PageRegionName): Promise<boolean> => {
    if (this.app.get().link === 'offline') return true;
    const { client } = this.spec;
    const address = () => client.source(region).get().address;
    const reading = client.retry(region);
    const asked = JSON.stringify(address());
    try {
      await reading;
    } catch {
      this.spec.fault();
    }
    const now = address();
    return now === undefined || JSON.stringify(now) === asked;
  };

  /** «Открыть» строки `notice().leftActs`. */
  readonly openLeft = async (act: PageLeftAct): Promise<void> => {
    try {
      await this.spec.client.openLeft(act);
    } catch {
      this.spec.fault();
    }
  };

  /** «Скрыть» строки `notice().leftActs`. */
  readonly forgetLeft = (act: PageLeftAct): void => {
    this.spec.client.forgetLeft(act);
  };

  /** «Открыть» уведомления: запись прочитана, экран — по размещению. */
  readonly openNote = async (
    key: string,
    address: AddressJson,
  ): Promise<void> => {
    this.notes.forget(key);
    const gaps = this.gaps;
    try {
      await this.spec.client.openLink(address);
    } catch {
      // О показе без модуля уже сказал `fault(модуль)` — второй строки нет.
      if (this.gaps === gaps) this.spec.fault();
    }
  };

  /** «Скрыть» уведомления. */
  readonly forgetNote = (key: string): void => {
    this.notes.forget(key);
  };

  readonly close = (region: PageRegionName): void => {
    if (region !== 'main') this.spec.client.close(region);
  };

  /** Связать место с областью; возврат — отвязать. */
  readonly connect = (
    region: PageRegionName,
    slot: ModuleSlot<Target>,
  ): (() => void) =>
    new RegionModules({
      client: this.placeable(),
      region,
      slot,
      entries: this.spec.entries,
      app: this.app,
      at: (address) => this.at(region, address),
    }).start();

  /** Области для модулей: экран, которого показать нечем, — как пустая. */
  private placeable(): Pick<PageClient, 'source'> {
    const seen = (state: PageViewState): PageViewState =>
      this.absent(state) === undefined
        ? state
        : { status: 'empty', refreshing: false, issues: [] };
    return {
      source: (region) => {
        const source = this.spec.client.source(region);
        return {
          get: () => seen(source.get()),
          subscribe: (listener) =>
            source.subscribe((state) => listener(seen(state))),
        };
      },
    };
  }

  at(region: PageRegionName, json: AddressJson): ModuleSlotGiven['at'] {
    return { kind: 'page', region, href: this.hrefOf(json) };
  }

  /** Экран без своего адреса — `/`. */
  private hrefOf(json: AddressJson): string {
    const address = this.codec.decode(json);
    const href = address.ok ? this.urls.url(address.value) : undefined;
    return href ?? '/';
  }

  bars(): readonly RegionBar[] {
    return REGIONS.map((region) =>
      this.bar(region, this.spec.client.source(region).get()),
    );
  }

  /** Полосы на каждую смену любой области, связи и входа. */
  watch(listener: (bars: readonly RegionBar[]) => void): () => void {
    const tell = () => listener(this.bars());
    const stops = REGIONS.map((region) =>
      this.spec.client.source(region).subscribe(tell),
    );
    let link = this.app.get().link;
    const changed = () => {
      if (link === this.app.get().link) return;
      link = this.app.get().link;
      tell();
    };
    stops.push(this.spec.client.session().subscribe(changed));
    this.own.add(changed);
    return () => {
      for (const stop of stops) stop();
      this.own.delete(changed);
    };
  }

  private bar(region: PageRegionName, state: PageViewState): RegionBar {
    const app = this.app.get();
    const absent = this.gone.has(region) || this.absent(state) !== undefined;
    const place: RegionPlace = absent
      ? { kind: 'absent' }
      : regionPlace(region, state, {
          link: app.link,
          guest: app.own?.subject === undefined,
          left: this.left.has(region),
        });
    return {
      region,
      open: place.kind !== 'closed',
      closable: region !== 'main',
      front: region === this.front,
      place,
      // Отказ в `loading` — прерванное чтение: его текст не «прежний экран».
      first:
        (region === 'main' && !this.shown) ||
        (state.status === 'refused' && place.kind === 'loading'),
      href:
        absent || state.address === undefined
          ? undefined
          : this.hrefOf(state.address),
    };
  }
}
