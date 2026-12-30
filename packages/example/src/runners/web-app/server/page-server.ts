import {
  MAX_CLIENT_TEXT,
  MAX_SERVER_TEXT,
  type PageAdmission,
  PageGate,
  PageHost,
  type PageHostSpec,
  PageSockets,
} from 'dmg-ui/web-ui';
import type { PageAssets } from './page-assets';

// Наименьший сервер страницы: берётся в проект файлом. Адрес — петля; за прокси
// и со своим доменом меняют `hostname`, `ORIGIN_HOSTS` и cookie здесь же.

/** Субъект вызывающего в домене продукта. */
type Subject = { readonly uuid: string };

/** Пропуск вкладки: им соединение доказывает, чьё оно. */
export type PagePasses = {
  /** Имя cookie. */
  readonly cookie: string;
  /** `uuid` по пропуску; не узнал — `undefined`. */
  readonly person: (token: string) => Promise<string | undefined>;
  /** Пропуск вкладке без годного; `undefined` — не выдаётся. */
  readonly issue: (request: Request) => Promise<string | undefined>;
};

export type PageServerSpec<U extends Subject> = Pick<
  PageHostSpec<U>,
  | 'app'
  | 'server'
  | 'callers'
  | 'places'
  | 'logger'
  | 'subjectToWire'
  | 'guests'
> & {
  readonly passes: PagePasses;
  readonly assets: PageAssets;
  readonly title: string;
  /** 0 — свободный порт. */
  readonly port: number;
  /** Отписка реакций приложения и уведомителя. */
  readonly off: () => void | Promise<void>;
};

const ORIGIN_HOSTS = ['127.0.0.1', 'localhost'];
const LOG_SOURCE = 'page-server';

/** Шесть условий привязки сокета — лист `web-channel-wire.md`, раздел 4.4. */
const SOCKET_OPTIONS = {
  maxPayloadLength: 3 * MAX_CLIENT_TEXT,
  backpressureLimit: 3 * MAX_SERVER_TEXT,
  closeOnBackpressureLimit: true,
  sendPings: true,
  idleTimeout: 60,
};

const NOSNIFF = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

const status = (code: number) => new Response(null, { status: code });

const asset = (text: string, type: string) =>
  new Response(text, {
    headers: { ...NOSNIFF, 'Content-Type': `${type}; charset=utf-8` },
  });

/** Значение cookie: ровно одно вхождение имени — как у `PageGate`. */
const cookieOf = (header: string | null, name: string): string | undefined => {
  const values = (header ?? '')
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${name}=`))
    .map((pair) => pair.slice(name.length + 1));
  return values.length === 1 ? values[0] : undefined;
};

export const servePage = async <U extends Subject>({
  passes,
  assets,
  title,
  port,
  off,
  ...spec
}: PageServerSpec<U>) => {
  const { logger } = spec;
  const host = new PageHost<U>({ ...spec, tokens: passes.person });
  const sockets = new PageSockets({ host, logger });
  let gate: PageGate;
  let policy = '';

  /** Без пропуска клиент не подключается: страница не несёт скрипта. */
  const page = async (request: Request): Promise<Response> => {
    const token = cookieOf(request.headers.get('cookie'), passes.cookie);
    const known =
      token !== undefined && (await passes.person(token)) !== undefined;
    const issued = known ? undefined : await passes.issue(request);
    const client =
      known || issued !== undefined
        ? '<script type="module" src="/_app.js"></script>'
        : '';
    const headers = new Headers({
      ...NOSNIFF,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy,
      'Referrer-Policy': 'same-origin',
    });
    if (issued !== undefined) {
      headers.set(
        'Set-Cookie',
        `${passes.cookie}=${issued}; HttpOnly; SameSite=Strict; Path=/`,
      );
    }
    return new Response(
      `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${Bun.escapeHTML(title)}</title><link rel="stylesheet" href="/_app.css"></head><body>${client}</body></html>`,
      { headers },
    );
  };

  const server = Bun.serve<PageAdmission>({
    hostname: '127.0.0.1',
    port,
    // Тело запроса странице не нужно.
    maxRequestBodySize: 1024,
    fetch(request, bound) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return status(405);
      }
      const { pathname } = new URL(request.url);
      if (pathname === '/_socket') {
        const admitted = gate.admit(request.headers);
        if (!admitted.ok) {
          logger.warn(LOG_SOURCE, 'запрос соединения отклонён');
          return status(403);
        }
        return bound.upgrade(request, { data: admitted.value })
          ? undefined
          : status(400);
      }
      if (pathname === '/_app.js') return asset(assets.code, 'text/javascript');
      if (pathname === '/_app.css') return asset(assets.styles, 'text/css');
      const chunk = assets.chunks.get(pathname);
      if (chunk !== undefined) return asset(chunk, 'text/javascript');
      if (pathname === '/favicon.ico') return status(204);
      if (pathname.startsWith('/_')) return status(404);
      return page(request);
    },
    // Текст броска в лог и ответ не идёт: в нём бывают пропуск и заголовки.
    error: () => {
      logger.error(LOG_SOURCE, 'сбой обработки запроса');
      return status(500);
    },
    websocket: {
      ...SOCKET_OPTIONS,
      // Лямбдами; `close` обязателен: освобождает доставку и подписки.
      open: (socket) => sockets.open(socket),
      message: (socket, data) => sockets.message(socket, data),
      close: (socket) => sockets.close(socket),
    },
  });

  const bound = server.port ?? port;
  const origins = ORIGIN_HOSTS.map((name) => `http://${name}:${bound}`);
  // Порт известен только теперь; до первого запроса `await` нет.
  gate = new PageGate({ origins, cookie: passes.cookie });
  policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self' ${origins.map((origin) => origin.replace('http', 'ws')).join(' ')}`,
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');

  let stopping: Promise<void> | undefined;
  /** Сначала вход, потом реакции: пришедшее после не исполняется. */
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      const closed = server.stop(true);
      await off();
      await closed;
    })();
    return stopping;
  };

  return { host, port: bound, origins, stop };
};
