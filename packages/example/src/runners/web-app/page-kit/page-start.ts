import { type AppCodeLoaders, type UiFault, UiIds } from 'dmg-ui';
import {
  type ClientEnd,
  LinkClick,
  type ModuleEntry,
  type ModulePassport,
  ModulePassports,
  ModuleShell,
  PageBrowserSocket,
  PageClient,
  type PageClientSpec,
  type PageClock,
  type PageHistoryPort,
  type PageNotes,
  PageReconnector,
  type PageRouteDef,
  PageSystemClock,
  type ViewSource,
} from 'dmg-ui/web-ui';
import { LinkPress, type LinkState } from './link-press';
import { PageRelease, RELEASE_WAIT_MS } from './page-release';
import { PageTheme } from './page-theme';
import { watchTurns } from './page-turn';
import { guardPresses } from './press-guard';
import { followSection } from './section-follow';
import { breakLine, faultLine } from './shell-focus';
import { startWebApp } from './web-app-start';

/** Что странице даёт среда: окно и адрес читает один `main.ts`. */
export type PageEnv = {
  readonly browser: Window;
  readonly root: HTMLElement;
  readonly origin: string;
  connect(): WebSocket;
  reload(): void;
  /** Строка консоли — только фиксированный текст. */
  log(text: string): void;
  /** Часы пауз и слов о связи; нет — часы среды. */
  readonly clock?: PageClock;
};

type PageStartSpec = {
  /** Реестр кода приложения — один `import()`. */
  load(): Promise<AppCodeLoaders>;
  /** Есть соединение и код: собрать страницу (`openPage`) и каркас. */
  ready(
    end: ClientEnd,
    codes: AppCodeLoaders,
    reconnector: PageReconnector,
    link: LinkPress,
  ): Promise<void>;
  /** До первого соединения: пропуск, если его выдаёт не сама страница. */
  admit?(): Promise<void>;
  /** Попытка соединиться не удалась: не кончился ли вход. */
  lost?(): void;
  readonly words: {
    readonly unavailable: string;
    readonly later: string;
    readonly retry: string;
  };
};

/** Страница не запустилась: фиксированный текст и «Повторить». */
const showFailure = (env: PageEnv, words: PageStartSpec['words']): void => {
  env.log(faultLine());
  const part = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    name: string,
    text: string,
  ) => {
    const node = env.root.ownerDocument.createElement(tag);
    node.className = name;
    node.textContent = text;
    return node;
  };
  const button = part('button', 'dmg-go', words.retry);
  button.type = 'button';
  button.onclick = () => env.reload();
  env.root.replaceChildren(
    part('h1', 'dmg-say', words.unavailable),
    part('p', 'dmg-sub', words.later),
    button,
  );
};

/** Нажатие по ним без связи пробует соединиться. */
const PRESSED = 'a[href], button';

/** Погашенное без связи действие вида. */
const OFF = 'button[aria-disabled="true"]';

/**
 * Сколько ждать после возврата на вкладку и появления сети, прежде чем
 * проверить связь. Замершая вкладка отдаёт `visibilitychange` раньше кадров,
 * накопленных за сон: проверка сразу увидела бы долгую тишину и закрыла живой
 * сокет вместе с непоказанными уведомлениями.
 */
export const RETURN_CHECK_MS = 250;

/**
 * Нажатие и возврат сети сокращают паузу переподключения и проверяют живое
 * соединение. Звать после `guardPresses`: погашенный им щелчок сюда не доходит.
 */
const hurryLink = (
  { browser }: PageEnv,
  reconnector: PageReconnector,
  link: LinkPress,
  clock: PageClock,
): void => {
  browser.addEventListener(
    'click',
    (event) => {
      const pressed = (event.target as Element | null)?.closest?.(PRESSED);
      if (!pressed) return;
      // Действие — погашенная без связи кнопка вида; прочее — переход.
      const inView = pressed.closest('.app-shown') !== null;
      const off = pressed.matches(OFF);
      link.press(inView && off);
      // Обрыв обнаружен этим щелчком (D-UI-265): кнопка погаснет только с
      // перерисовкой, а нажатие уже не уйдёт.
      if (!inView || off || link.state.get() !== 'trying') return;
      clock.after(0, () => {
        if (pressed.matches(OFF)) link.act();
      });
    },
    true,
  );
  // Сеть вернулась или телефон достали из кармана: не ждать паузу. Щелчок
  // выше ждать не может — действие ушло бы в мёртвую линию.
  let returning: (() => void) | undefined;
  const returned = () => {
    returning ??= clock.after(RETURN_CHECK_MS, () => {
      returning = undefined;
      reconnector.now();
    });
  };
  browser.addEventListener('online', returned);
  browser.addEventListener('visibilitychange', () => {
    if (browser.document.visibilityState === 'visible') returned();
  });
  browser.addEventListener('pagehide', () => returning?.());
};

/**
 * Запуск страницы: лишние нажатия, соединение и код вместе, отказ словами.
 * @see ./page-start.test.ts
 */
export const startPage = async (
  env: PageEnv,
  spec: PageStartSpec,
): Promise<void> => {
  // До каркаса и модулей: их обработчики лишнего нажатия не увидят.
  guardPresses(env.browser);
  const clock = env.clock ?? new PageSystemClock();
  const reconnector = new PageReconnector({
    sockets: () => new PageBrowserSocket(env.connect()),
    clock,
    failed: () => {
      link.failed();
      spec.lost?.();
    },
  });
  const link = new LinkPress({ now: () => reconnector.now(), clock });
  hurryLink(env, reconnector, link, clock);
  env.browser.addEventListener('pagehide', () => reconnector.close());
  // Страница из кэша «Назад»: сокет закрыт навсегда — загрузить заново.
  env.browser.addEventListener('pageshow', (event) => {
    if (event.persisted) env.reload();
  });
  await startWebApp({
    connect: async () => {
      await spec.admit?.();
      const end = await reconnector.connect();
      link.connected();
      return end;
    },
    load: () => spec.load(),
    ready: (end, codes) => spec.ready(end, codes, reconnector, link),
    failed: () => {
      reconnector.close();
      showFailure(env, spec.words);
    },
  });
};

type PageOpenSpec = Pick<
  PageClientSpec,
  'app' | 'end' | 'codes' | 'stepPlace' | 'reviveSubject' | 'notFound'
> &
  Required<Pick<PageClientSpec, 'placements'>> & {
    readonly routes: readonly PageRouteDef[];
    readonly history: PageHistoryPort;
    /** Слова уведомлений — один `import()`. */
    notes(): Promise<PageNotes>;
    /** Что `startPage` отдал `ready`: ему сообщают о возврате связи. */
    readonly link: LinkPress;
    entries(
      client: PageClient,
      passports: readonly ModulePassport[],
      fault: (module: string) => void,
    ): readonly ModuleEntry<HTMLElement>[];
  };

type OpenPage = {
  readonly client: PageClient;
  readonly shell: ModuleShell<HTMLElement>;
  readonly passports: readonly ModulePassport[];
  /** Слова о связи после нажатия — для каркаса. */
  readonly link: ViewSource<LinkState>;
  /** Тема страницы: каркасу — выбор. */
  readonly theme: PageTheme;
  /** После монтирования каркаса: щелчки, заголовок с фокусом и первый экран. */
  boot(): Promise<void>;
};

/**
 * Жив ли на сервере входной файл этой страницы. Адрес берётся из тега сразу:
 * каркас потом снимает разметку вместе с ним. Нет тега — проверять нечего.
 */
const entryProbe = ({ browser }: PageEnv): (() => Promise<number>) => {
  const entry = browser.document.querySelector<HTMLScriptElement>(
    'script[type="module"][src]',
  )?.src;
  return async () => {
    if (entry === undefined) return 200;
    const { status } = await browser.fetch(entry, {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(RELEASE_WAIT_MS),
    });
    return status;
  };
};

/**
 * Worker «Нет связи» — после первого экрана. Нет API, отказ, частный режим —
 * страница живёт без него. Сервер без `install` файла не отдаёт: просить его —
 * 404 в консоли на каждой загрузке. Признак — ссылка на манифест, её ставит
 * `pageInstall`, в том числе с `worker: false`.
 */
const registerWorker = async ({ browser }: PageEnv): Promise<void> => {
  try {
    if (!browser.document.querySelector('link[rel="manifest"]')) return;
    await browser.navigator.serviceWorker?.register('/_sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  } catch {
    // Сказать человеку нечего и делать нечего.
  }
};

/**
 * Вернулся на вкладку или в окно — показанные экраны перечитываются: отметка,
 * сделанная мимо страницы, видна без перезагрузки. `focus` — для окна рядом с
 * другим приложением: видимость вкладки там не меняется. Срок и один таймер на
 * оба события — чтение одно; срок тот же, что у проверки связи, чтобы
 * замеченный после сна обрыв шёл раньше чтения.
 */
const rereadOnReturn = (
  { browser, clock = new PageSystemClock() }: PageEnv,
  client: PageClient,
): void => {
  let reading: (() => void) | undefined;
  const returned = () => {
    if (browser.document.visibilityState !== 'visible') return;
    reading ??= clock.after(RETURN_CHECK_MS, () => {
      reading = undefined;
      client.refresh();
    });
  };
  browser.addEventListener('visibilitychange', returned);
  browser.addEventListener('focus', returned);
  browser.addEventListener('pagehide', () => reading?.());
};

/**
 * Клиент страницы и правила каркаса на одном соединении. О новом выпуске
 * спрашивает после возврата связи и после неудачной загрузки кода.
 */
export const openPage = (env: PageEnv, spec: PageOpenSpec): OpenPage => {
  const { entries, notes, link: pressed, ...given } = spec;
  const { app, routes, placements } = given;
  const fault = (module?: string) => env.log(faultLine(module));
  // Ошибка клиента в `fault` не идёт: аргумент — имя раздела.
  // Порядок: сначала текст, потом `client` — сбой может прийти из конструктора.
  const failed = ({ error }: UiFault) => {
    const line = breakLine(error);
    if (line !== undefined && client.session().get().link === 'offline') {
      env.log(line);
    } else {
      fault();
    }
  };
  const client = new PageClient({
    ...given,
    observer: { record: () => {} },
    faults: failed,
  });
  rereadOnReturn(env, client);
  const passports = ModulePassports.of(app, routes);
  const theme = new PageTheme(env.browser);
  const release = new PageRelease({
    ask: entryProbe(env),
    outdated: () => shell.outdated(),
  });
  const shell = new ModuleShell<HTMLElement>({
    app,
    routes,
    placements,
    client,
    entries: entries(client, passports, fault).map(({ passport, load }) => ({
      passport,
      load: (attempt) => release.chunk(load(attempt)),
    })),
    notes: () => release.chunk(notes()),
    now: Date.now,
    theme: theme.source,
    fault,
  });
  // После переподключения сервер мог стать новым выпуском.
  let dropped = false;
  client.session().subscribe(({ link }) => {
    if (link === 'online' && dropped) {
      pressed.linked();
      void release.check();
    }
    dropped = link !== 'online';
  });
  return {
    client,
    shell,
    passports,
    link: pressed.state,
    theme,
    boot: async () => {
      followLinks(env, shell, passports);
      const ids = new UiIds(app.set);
      // До `client.boot()`: первый экран — уже под слежением.
      watchTurns({
        browser: env.browser,
        shell,
        address: (region) => client.source(region).get().address,
        label: ({ screen }) => ids.findScreen(screen)?.label,
      });
      await client.boot().catch(() => fault());
      void registerWorker(env);
    },
  };
};

/** Щелчок по ссылке страницы — переход внутри неё по правилу `LinkClick`. */
const followLinks = (
  { browser, origin }: PageEnv,
  shell: ModuleShell<HTMLElement>,
  passports: readonly ModulePassport[],
): void => {
  const sections = new Set(
    passports.flatMap(({ menu }) => menu.map(({ href }) => href)),
  );
  browser.addEventListener('click', (event) => {
    const anchor =
      event.target instanceof Element ? event.target.closest('a') : null;
    if (anchor === null) return;
    const path = LinkClick.target(
      {
        href: anchor.getAttribute('href') ?? undefined,
        button: event.button,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        defaultPrevented: event.defaultPrevented,
        target: anchor.getAttribute('target') ?? undefined,
        download: anchor.hasAttribute('download'),
      },
      origin,
    );
    if (path === undefined) return;
    event.preventDefault();
    void (sections.has(path) ? followSection(shell, path) : shell.follow(path));
  });
};
