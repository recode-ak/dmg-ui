import {
  type PageAdmission,
  PageGate,
  PageLogThrottle,
  PageSockets,
} from 'dmg-ui/web-ui';
import { PASS_TTL_S } from '../../web-app/server/page-server';
import { cookiesOf } from '../../web-app/sign-in/attempt';
import { OpenSockets } from '../../web-app/sign-in/open-sockets';
import { recheckSockets } from '../../web-app/sign-in/recheck-sockets';
import { signInRoutes } from '../../web-app/sign-in/sign-in-routes';
import { TelegramEntry } from '../../web-app/sign-in/telegram-entry';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { WEB_COOKIE, WEB_PATHS } from '../common/web.const';
import { GuestPasses } from './guest-passes';
import { OpenEntry } from './open-entry';
import { PageShell } from './page-shell';
import { SHELL_TEXTS } from './page-shell.const';
import { PeopleTokens } from './people-tokens';
import { RunnerWeb } from './runner-web';
import { PAGES_PRODUCT } from './web-product';
import {
  BIND_HOST,
  COOKIE_ATTRIBUTES,
  LASTING,
  LOG_SOURCE,
  MAX_REQUEST_BODY,
  NO_THEME,
  ORIGIN_HOSTS,
  SERVER_LOGS,
  SOCKET_OPTIONS,
} from './web-server.const';
import type {
  WebAssets,
  WebChunk,
  WebFont,
  WebProduct,
  WebServerHandle,
  WebServerSpec,
} from './web-server.types';

/**
 * Привязка примера к сети: `Bun.serve` с сокетом страничного канала по шести
 * условиям гайда «Web-канал» (`web-channel-wire.md`, раздел 4.4). Страница на любой путь, кроме
 * служебных `/_…`; вход `POST /_enter/<ключ>` выдаёт пропуск человека; сокет
 * открывают только ворота `PageGate` (источник из списка, пропуск в cookie), и
 * `data` сокета — только их ответ. Файлы по пути запроса не читаются; в лог
 * идут фиксированные строки: ни пропусков, ни `Cookie`, ни `Origin`, ни
 * текста бросков.
 */
export class WebServer {
  /** Отказ соединения пишется не чаще раза в час на причину. */
  private readonly refusals = new PageLogThrottle();
  /** Сборка клиента и стили: один раз на процесс, до первого `Bun.serve`. */
  private static readonly assets = new Map<
    WebProduct['assets'],
    Promise<WebAssets>
  >();

  /** Сколько раз пропуск просил кусок «через раз». */
  private readonly asked = new Map<string, number>();

  /** Вход без пропуска — только у продукта с `open`. */
  private readonly open: OpenEntry | undefined;
  /** Настоящий вход — только у открытого продукта с `signIn`. */
  private readonly entryOf: TelegramEntry | undefined;
  private readonly signed: ReturnType<typeof signInRoutes> | undefined;
  private origins: readonly string[] = [];
  private gate: PageGate | undefined;
  /** Открытые соединения по пропуску: выход закрывает свои. */
  private readonly opened = new OpenSockets();
  private server: Bun.Server<PageAdmission> | undefined;
  private stopping: Promise<void> | undefined;

  private constructor(
    private readonly spec: WebServerSpec,
    private readonly web: RunnerWeb,
    private readonly tokens: PeopleTokens,
    private readonly assetsOf: WebAssets,
    private readonly product: WebProduct,
    passes: GuestPasses | undefined,
  ) {
    const signIn = passes === undefined ? undefined : product.signIn;
    if (passes !== undefined) {
      this.open = new OpenEntry(
        tokens,
        passes,
        () => this.origins,
        (uuid) => web.switchAdmin(uuid),
        signIn === undefined
          ? undefined
          : { passes: signIn.passes, passCookie: WebServer.passCookie },
      );
    }
    if (signIn !== undefined) {
      // До `Bun.serve`: негодное поле `telegram` — бросок без занятого порта.
      this.entryOf = new TelegramEntry({
        signIn,
        logger: spec.logger,
        cookie: WEB_COOKIE,
        secure: false,
        passCookie: WebServer.passCookie,
        replaced: (hash) => this.opened.closeReplaced(hash),
        origins: () => this.origins,
        page: {
          title: assetsOf.title ?? SHELL_TEXTS.title,
          sheet: assetsOf.sheet ?? WEB_PATHS.styles,
          theme: assetsOf.theme ?? NO_THEME,
        },
      });
      this.signed = signInRoutes({
        entry: this.entryOf,
        passes: signIn.passes,
        cookie: WEB_COOKIE,
        passCookie: WebServer.passCookie,
        opened: this.opened,
        gate: () => this.admitting(),
        origins: () => this.origins,
        logger: spec.logger,
        source: LOG_SOURCE,
      });
    }
  }

  private static passCookie(value: string, maxAge: number): string {
    return `${WEB_COOKIE}=${value}; ${COOKIE_ATTRIBUTES}; Max-Age=${maxAge}`;
  }

  /** Ворота заведены до первого запроса. */
  private admitting(): PageGate {
    if (this.gate === undefined) throw new Error('сервер ещё не слушает');
    return this.gate;
  }

  /** `uuid` по пропуску: вошедшего, человека, гостя. */
  private static async personOf(
    token: string,
    { signIn }: WebProduct,
    tokens: PeopleTokens,
    passes: GuestPasses | undefined,
  ): Promise<string | undefined> {
    return (
      signIn?.passes.person(token) ??
      (await tokens.personOf(token)) ??
      passes?.uuidOf(token)
    );
  }

  /** Запускает сервер; порт занят или сборка нарушает границы — бросок. */
  static async start(spec: WebServerSpec): Promise<WebServerHandle> {
    const tokens = await PeopleTokens.open(spec.dataDir, spec.uid);
    const product = spec.product ?? PAGES_PRODUCT;
    const assets = await WebServer.loadAssets(spec, product);
    const passes = !product.open
      ? undefined
      : await GuestPasses.open(spec.dataDir, spec.uid);
    const personOf = (token: string): Promise<string | undefined> =>
      WebServer.personOf(token, product, tokens, passes);
    const web = RunnerWeb.assemble({
      product,
      dataDir: spec.dataDir,
      tokens: personOf,
      logger: spec.logger,
      delayMs: spec.delayMs,
      ...(spec.wait === undefined ? {} : { wait: spec.wait }),
    });
    const server = new WebServer(spec, web, tokens, assets, product, passes);
    return server.listen(() =>
      recheckSockets(server.opened, personOf, spec.logger, LOG_SOURCE),
    );
  }

  private static loadAssets(
    spec: WebServerSpec,
    { assets }: WebProduct,
  ): Promise<WebAssets> {
    let built = WebServer.assets.get(assets);
    if (built === undefined) {
      built = assets().catch((error) => {
        WebServer.assets.delete(assets);
        spec.logger.error(LOG_SOURCE, SERVER_LOGS.assets);
        throw error;
      });
      WebServer.assets.set(assets, built);
    }
    return built;
  }

  private listen(recheck: () => Promise<void>): WebServerHandle {
    const { spec } = this;
    const sockets = new PageSockets({
      host: this.web.host,
      logger: spec.logger,
      ...(spec.frames === undefined ? {} : { frames: spec.frames }),
    });
    const server = Bun.serve<PageAdmission>({
      hostname: BIND_HOST,
      port: spec.port,
      // Тело запроса серверу не нужно: входные `POST` его не читают.
      maxRequestBodySize: MAX_REQUEST_BODY,
      fetch: (request, bound) => this.handle(request, bound),
      error: () => {
        spec.logger.error(LOG_SOURCE, SERVER_LOGS.failure);
        return new Response(null, { status: 500 });
      },
      websocket: {
        ...SOCKET_OPTIONS,
        // `close` обязателен: освобождает доставку, подписки и сессию.
        open: (socket) => {
          this.opened.add(socket.data.token, socket);
          return sockets.open(socket);
        },
        message: (socket, data) => sockets.message(socket, data),
        close: (socket) => {
          this.opened.delete(socket.data.token, socket);
          return sockets.close(socket);
        },
      },
    });
    this.server = server;
    const port = server.port ?? spec.port;
    const origins = ORIGIN_HOSTS.map((host) => `http://${host}:${port}`);
    this.origins = origins;
    // Ворота создаются с известным портом; до первого запроса `await` нет.
    this.gate = new PageGate({ origins, cookie: WEB_COOKIE });
    return { port, origins, stop: () => this.stop(), recheck };
  }

  private stop(): Promise<void> {
    this.stopping ??= (async () => {
      // Порядок остановки: сначала вход, потом уведомитель. Задержанный вызов
      // освобождается в том же ходе, без ожидания сервера, — он не исполняется.
      this.opened.stop();
      const input = this.server?.stop(true);
      await this.web.close();
      await input;
    })();
    return this.stopping;
  }

  private handle(
    request: Request,
    bound: Bun.Server<PageAdmission>,
  ): Response | undefined | Promise<Response | undefined> {
    // Битый `Host` — мусор снаружи, а не сбой: без `error` в журнале.
    const url = URL.parse(request.url);
    if (url === null) return WebServer.status(400);
    const { pathname } = url;
    // Раньше ключей: `/_enter/back` начинается так же, как `/_enter/<ключ>`.
    const signed = this.signed?.(request, bound);
    if (signed !== undefined) return signed;
    if (pathname.startsWith(WEB_PATHS.enter)) {
      return this.enter(request, pathname);
    }
    const opened = this.open && this.entry(this.open, request, pathname);
    if (opened !== undefined) return opened;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return WebServer.status(405);
    }
    if (pathname === WEB_PATHS.socket) return this.upgrade(request, bound);
    const { code, styles, entry, sheet } = this.assetsOf;
    if (pathname === (entry ?? WEB_PATHS.app)) {
      return WebServer.asset(code, 'text/javascript', entry !== undefined);
    }
    if (pathname === (sheet ?? WEB_PATHS.styles)) {
      return WebServer.asset(styles, 'text/css', sheet !== undefined);
    }
    const font = this.assetsOf.fonts?.find(({ path }) => pathname === path);
    if (font !== undefined) return WebServer.font(font);
    const file = this.assetsOf.files?.get(pathname);
    if (file !== undefined) {
      return new Response(file.body, { headers: file.headers });
    }
    if (pathname === '/favicon.ico') return WebServer.status(204);
    const chunk = this.assetsOf.chunks?.find(
      ({ path }) => pathname === `/${path}`,
    );
    if (chunk !== undefined) return this.chunk(request, chunk);
    if (pathname.startsWith('/_')) return WebServer.status(404);
    return this.page(request);
  }

  /** Кусок сборки; «через раз» — 503 на каждый нечётный запрос пропуска. */
  private chunk(request: Request, chunk: WebChunk): Response {
    const token = WebServer.cookie(request.headers.get('cookie'));
    if (chunk.flaky && token !== undefined && this.tokens.keyOf(token)) {
      const key = `${token} ${chunk.path}`;
      const before = this.asked.get(key) ?? 0;
      this.asked.set(key, before + 1);
      if (before % 2 === 0) return WebServer.status(503);
    }
    // Код «через раз» не держим: иначе отказ показать было бы нечем.
    return WebServer.asset(chunk.code, 'text/javascript', !chunk.flaky);
  }

  /** Сокет: ворота решают по источнику и cookie; `data` — только их ответ. */
  private upgrade(
    request: Request,
    bound: Bun.Server<PageAdmission>,
  ): Response | undefined {
    const admitted = this.gate?.admit(request.headers);
    if (admitted === undefined || !admitted.ok) {
      // Ворота ставятся после `Bun.serve`: запрос раньше них — причина `gate`.
      const reason = admitted?.ok === false ? admitted.error : 'gate';
      if (this.refusals.due(reason)) {
        this.spec.logger.warn(LOG_SOURCE, SERVER_LOGS.socketRefused, {
          reason,
        });
      }
      return WebServer.status(403);
    }
    return bound.upgrade(request, { data: admitted.value })
      ? undefined
      : WebServer.status(400);
  }

  /** Адреса входа без пропуска; прочие — `undefined`. */
  private entry(
    open: OpenEntry,
    request: Request,
    pathname: string,
  ): Response | Promise<Response> | undefined {
    const token = WebServer.cookie(request.headers.get('cookie'));
    if (pathname === WEB_PATHS.me) {
      return request.method === 'GET' ? open.me(token) : WebServer.status(405);
    }
    // `GET /_guest` — прочий служебный адрес: читающий запрос пропуска не выдаёт.
    if (pathname === WEB_PATHS.guest && request.method !== 'POST') {
      return undefined;
    }
    const post = {
      [WEB_PATHS.guest]: () => open.guest(token),
      [WEB_PATHS.leave]: () => {
        // Пропуска примера не отзываются; соединения по нему закрываются.
        if (token !== undefined) this.opened.close(token);
        return open.leave(request);
      },
      [WEB_PATHS.rights]: () => open.rights(token),
    }[pathname];
    if (post === undefined) return undefined;
    if (request.method !== 'POST') return WebServer.status(405);
    return this.foreign(request) ? WebServer.status(403) : post();
  }

  /** Источник `POST` не из списка: ворота годны и при отказе `token` — cookie у входящего может не быть. */
  private foreign(request: Request): boolean {
    const verdict = this.gate?.admit(request.headers);
    if (verdict !== undefined && (verdict.ok || verdict.error !== 'origin')) {
      return false;
    }
    this.spec.logger.warn(LOG_SOURCE, SERVER_LOGS.enterRefused);
    return true;
  }

  /**
   * Вход `POST /_enter/<ключ>`: сначала источник, потом ключ человека. Ответ —
   * `303` и cookie с пропуском из каталога данных: на `/`, у раннера без
   * входа — на место, откуда пришли.
   */
  private enter(request: Request, pathname: string): Response {
    if (request.method !== 'POST') return WebServer.status(405);
    if (this.foreign(request)) return WebServer.status(403);
    const token = this.tokens.tokenOf(pathname.slice(WEB_PATHS.enter.length));
    if (token === undefined) return WebServer.status(404);
    const cookie = `${WEB_COOKIE}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${PASS_TTL_S}`;
    if (this.open !== undefined) return this.open.back(request, cookie);
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/',
        'Set-Cookie': cookie,
        'Cache-Control': 'no-store',
      },
    });
  }

  /**
   * Страница на любой путь: приложение с годным пропуском, иначе «Кто ты?»; у
   * раннера без входа — одна всем. Клиент разбирает адрес сам.
   */
  private page(request: Request): Response {
    const key = this.tokens.keyOf(
      WebServer.cookie(request.headers.get('cookie')) ?? '',
    );
    const person = EXAMPLE_PEOPLE.find((candidate) => candidate.key === key);
    const { html, headers } = PageShell.render({
      person,
      port: this.server?.port ?? this.spec.port,
      routes: this.product.links,
      open: this.open !== undefined,
      ...(this.entryOf === undefined
        ? {}
        : { formAction: this.entryOf.formAction }),
      ...(this.assetsOf.entry === undefined
        ? {}
        : { entry: this.assetsOf.entry }),
      ...(this.assetsOf.sheet === undefined
        ? {}
        : { sheet: this.assetsOf.sheet }),
      ...(this.assetsOf.title === undefined
        ? {}
        : { title: this.assetsOf.title }),
      ...(this.assetsOf.head === undefined
        ? {}
        : { install: this.assetsOf.head }),
      ...(this.assetsOf.theme === undefined
        ? {}
        : { theme: this.assetsOf.theme }),
      ...(this.product.page === undefined ? {} : { page: this.product.page }),
    });
    return new Response(html, { status: 200, headers });
  }

  /**
   * Значение cookie пропуска: ровно одно вхождение имени, иначе `undefined`.
   * Правило повторяет `PageGate` (два вхождения — какое верное, неизвестно).
   */
  private static cookie(header: string | null): string | undefined {
    const values = cookiesOf(header, WEB_COOKIE);
    return values.length === 1 ? values[0] : undefined;
  }

  /** `lasting` — имя несёт хеш: браузер держит файл год и не переспрашивает. */
  private static asset(text: string, type: string, lasting: boolean): Response {
    return new Response(text, {
      headers: {
        'Content-Type': `${type}; charset=utf-8`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': lasting ? LASTING : 'no-store',
      },
    });
  }

  private static font({ bytes }: WebFont): Response {
    return new Response(bytes, {
      headers: {
        'Content-Type': 'font/woff2',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': LASTING,
      },
    });
  }

  private static status(code: number): Response {
    return new Response(null, {
      status: code,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
