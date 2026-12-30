import type { AppCodeLoaders } from 'dmg-ui';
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
  type PageHistoryPort,
  type PageNotes,
  PageReconnector,
  type PageRouteDef,
  PageSystemClock,
} from 'dmg-ui/web-ui';
import { PageRelease, RELEASE_WAIT_MS } from './page-release';
import { guardPresses } from './press-guard';
import { faultLine } from './shell-focus';
import { themeSource } from './theme-source';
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
};

type PageStartSpec = {
  /** Реестр кода приложения — один `import()`. */
  load(): Promise<AppCodeLoaders>;
  /** Есть соединение и код: собрать страницу (`openPage`) и каркас. */
  ready(
    end: ClientEnd,
    codes: AppCodeLoaders,
    reconnector: PageReconnector,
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
  const reconnector = new PageReconnector({
    sockets: () => new PageBrowserSocket(env.connect()),
    clock: new PageSystemClock(),
    failed: () => spec.lost?.(),
  });
  env.browser.addEventListener('pagehide', () => reconnector.close());
  // Страница из кэша «Назад»: сокет закрыт навсегда — загрузить заново.
  env.browser.addEventListener('pageshow', (event) => {
    if (event.persisted) env.reload();
  });
  await startWebApp({
    connect: async () => {
      await spec.admit?.();
      return reconnector.connect();
    },
    load: () => spec.load(),
    ready: (end, codes) => spec.ready(end, codes, reconnector),
    failed: () => {
      reconnector.close();
      showFailure(env, spec.words);
    },
  });
};

type PageOpenSpec = Pick<
  PageClientSpec,
  'app' | 'end' | 'codes' | 'stepPlace' | 'reviveSubject'
> &
  Required<Pick<PageClientSpec, 'placements'>> & {
    readonly routes: readonly PageRouteDef[];
    readonly history: PageHistoryPort;
    /** Слова уведомлений — один `import()`. */
    notes(): Promise<PageNotes>;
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
  /** После монтирования каркаса: щелчки по ссылкам и первый экран. */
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
 * страница живёт без него.
 */
const registerWorker = async ({ browser }: PageEnv): Promise<void> => {
  try {
    await browser.navigator.serviceWorker?.register('/_sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  } catch {
    // Сказать человеку нечего и делать нечего.
  }
};

/**
 * Клиент страницы и правила каркаса на одном соединении. О новом выпуске
 * спрашивает после возврата связи и после неудачной загрузки кода.
 */
export const openPage = (env: PageEnv, spec: PageOpenSpec): OpenPage => {
  const { entries, notes, ...given } = spec;
  const { app, routes, placements } = given;
  const fault = (module?: string) => env.log(faultLine(module));
  // Ошибка клиента в `fault` не идёт: аргумент — имя раздела.
  const failed = () => fault();
  const client = new PageClient({
    ...given,
    observer: { record: () => {} },
    faults: failed,
  });
  const passports = ModulePassports.of(app, routes);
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
    theme: themeSource(env.browser),
    fault,
  });
  // После переподключения сервер мог стать новым выпуском.
  let dropped = false;
  client.session().subscribe(({ link }) => {
    if (link === 'online' && dropped) void release.check();
    dropped = link !== 'online';
  });
  return {
    client,
    shell,
    passports,
    boot: async () => {
      followLinks(env, shell);
      await client.boot().catch(failed);
      void registerWorker(env);
    },
  };
};

/** Щелчок по ссылке страницы — переход внутри неё по правилу `LinkClick`. */
const followLinks = (
  { browser, origin }: PageEnv,
  shell: ModuleShell<HTMLElement>,
): void => {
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
    void shell.follow(path);
  });
};
