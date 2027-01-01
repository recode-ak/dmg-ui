import { cookiesOf } from './attempt';
import type { OpenSockets } from './open-sockets';
import { ownPlace } from './own-place';
import type { PersonPasses } from './person-passes';
import { ENTRY_PATHS, type TelegramEntry } from './telegram-entry';

// Адреса входа и выхода одни у любого сервера приложения: сервер даёт ворота,
// cookie и свои соединения.

const LEAVE = '/_leave';

export type SignInRoutesSpec = {
  readonly entry: TelegramEntry;
  readonly passes: PersonPasses;
  /** Имя cookie пропуска. */
  readonly cookie: string;
  /** `Set-Cookie` пропуска: тот же, что у прочих ответов сервера. */
  readonly passCookie: (pass: string, maxAge: number) => string;
  /** Открытые соединения по пропуску: выход закрывает свои. */
  readonly opened: OpenSockets;
  /** Ворота и источники спрашиваются на запросе: порт известен после старта. */
  readonly gate: () => Gate;
  readonly origins: () => readonly string[];
  readonly logger: {
    warn(source: string, message: string): void;
    error(source: string, message: string): void;
  };
  readonly source: string;
};

/** Ворота сервера (`PageGate`): здесь нужен только отказ по источнику. */
type Gate = {
  admit(
    headers: Headers,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string };
};

/** Сколько ждать ответ на этот запрос: у `Bun.serve` — `timeout`. */
type Patient = { timeout(request: Request, seconds: number): void };

const status = (code: number) =>
  new Response(null, {
    status: code,
    headers: { 'Cache-Control': 'no-store' },
  });

/**
 * `/_enter`, `/_enter/back`, `/_enter/out` и `POST /_leave`; прочие запросы —
 * `undefined`.
 * @see ../server/page-server-sign-in.test.ts
 */
export const signInRoutes = ({
  entry,
  passes,
  cookie,
  passCookie,
  opened,
  gate,
  origins,
  logger,
  source,
}: SignInRoutesSpec) => {
  /** `Origin` запроса, если он свой; без него и чужой — `undefined`. */
  const ownOrigin = (request: Request): string | undefined => {
    const from = request.headers.get('origin');
    const admitted = gate().admit(request.headers);
    return from === null || (!admitted.ok && admitted.error === 'origin')
      ? undefined
      : from;
  };

  /**
   * `POST /_leave`. Порядок важен: сначала удалён пропуск, потом закрыты его
   * сокеты — переподключившийся получит отказ. Удалить не вышло — бросок и
   * 500: cookie цела, сокеты живы, человек не вышел и видит это.
   */
  const leave = (request: Request): Response => {
    const from = ownOrigin(request);
    if (from === undefined) {
      logger.warn(source, 'выход отклонён');
      return status(403);
    }
    // Имя дважды — выходят оба: стёртая cookie при живом пропуске обманула бы.
    for (const token of cookiesOf(request.headers.get('cookie'), cookie)) {
      passes.remove(token);
      opened.close(token);
    }
    return new Response(null, {
      status: 303,
      headers: {
        'Cache-Control': 'no-store',
        // Корень — того источника, откуда пришли: там и cookie.
        Location: ownPlace(request.headers.get('referer'), [
          from,
          ...origins(),
        ]),
        'Set-Cookie': passCookie('', 0),
      },
    });
  };

  /**
   * `GET /_enter/back`. Бросок — на «не вышло», а не пустой 500: адрес с
   * кодом уходит из строки, человек читает слова.
   */
  const back = async (request: Request, bound: Patient): Promise<Response> => {
    // `HEAD` сжёг бы код.
    if (request.method !== 'GET') return status(405);
    // Обмен и `person` вместе дольше срока простоя сервера (10 с).
    bound.timeout(request, entry.patienceS);
    try {
      return await entry.back(request);
    } catch {
      // Текст броска не пишется: в нём бывают пропуск и код.
      logger.error(source, 'возврат входа не удался');
      return new Response(null, {
        status: 303,
        headers: {
          'Cache-Control': 'no-store',
          Location: `${ENTRY_PATHS.out}?why=ours`,
        },
      });
    }
  };

  return (
    request: Request,
    bound: Patient,
  ): Response | Promise<Response> | undefined => {
    const { pathname } = new URL(request.url);
    if (pathname === ENTRY_PATHS.enter && request.method === 'POST') {
      const from = ownOrigin(request);
      if (from === undefined) {
        logger.warn(source, 'вход отклонён');
        return status(403);
      }
      return entry.enter(request, from);
    }
    if (pathname === ENTRY_PATHS.back) {
      return back(request, bound).then((response) => {
        // В адресе — код входа: дальше он не должен уйти ни одним ответом
        // обработчика этого адреса.
        response.headers.set('Referrer-Policy', 'no-referrer');
        return response;
      });
    }
    if (pathname === ENTRY_PATHS.out && request.method === 'GET') {
      return entry.out(request);
    }
    if (pathname === LEAVE && request.method === 'POST') return leave(request);
    return undefined;
  };
};
