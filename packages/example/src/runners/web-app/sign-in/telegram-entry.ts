import * as v from 'valibot';
import {
  ATTEMPT_TTL_MS,
  attemptCookie,
  attemptSetCookie,
  challengeOf,
  cookiesOf,
  type HeldAttempt,
  newAttempt,
  readAttempt,
} from './attempt';
import { ownPlace } from './own-place';
import { hashOf } from './person-passes';
import type { SignIn, SignInWhy, TelegramPerson } from './sign-in.types';
import { TELEGRAM_ORIGIN, TelegramKeys } from './telegram-keys';

/** Адреса входа. Под `/_` — worker их не берёт и местом возврата они не бывают. */
export const ENTRY_PATHS = {
  enter: '/_enter',
  back: '/_enter/back',
  out: '/_enter/out',
} as const;

const LOG_SOURCE = 'sign-in';
/** На обмен и ключи вместе. */
const EXCHANGE_MS = 10_000;
const PERSON_MS = 10_000;
/** Столько помнится исход возврата: F5 посреди обмена не сжигает код. */
const HOLD_MS = 60_000;
const MAX_PENDING = 50;
const LOOPBACK = ['127.0.0.1', 'localhost'];

/** Коды ошибок OAuth, что пишутся в лог; прочее — чужой текст. */
const OAUTH_ERRORS = [
  'access_denied',
  'invalid_client',
  'invalid_grant',
  'invalid_request',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
  'unauthorized_client',
  'unsupported_grant_type',
  'unsupported_response_type',
];

const WHY = v.picklist([
  'denied',
  'silent',
  'late',
  'lost',
  'ours',
  'busy',
  'unknown',
]);
const TokenAnswer = v.object({
  error: v.optional(v.unknown()),
  id_token: v.optional(v.unknown()),
});
const Person = v.variant('kind', [
  v.object({
    kind: v.literal('known'),
    uuid: v.pipe(v.string(), v.nonEmpty()),
  }),
  v.object({ kind: v.literal('unknown') }),
  v.object({ kind: v.literal('busy') }),
]);

type Outcome =
  | { readonly why: 'done'; readonly pass: string }
  | {
      readonly why: SignInWhy;
      /** Где отказано. */
      readonly step?: string;
      readonly status?: number;
      readonly error?: string;
    };

type Log = (
  source: string,
  message: string,
  meta: Record<string, unknown>,
) => void;

export type TelegramEntrySpec = {
  readonly signIn: SignIn;
  readonly logger: {
    readonly info: Log;
    readonly warn: Log;
    readonly error: Log;
  };
  /** Имя cookie пропуска. */
  readonly cookie: string;
  /** Под HTTPS. */
  readonly secure: boolean;
  /** `Set-Cookie` пропуска: тот же, что у прочих ответов сервера. */
  readonly passCookie: (pass: string, maxAge: number) => string;
  /** Вход сменил пропуск, прежняя строка удалена: его соединения — за сервером. */
  readonly replaced: (hash: string) => void;
  /** Свой домен, если есть: он корень, когда места нет. */
  readonly domain?: string;
  /** Свои источники; спрашиваются на запросе — порт известен после старта. */
  readonly origins: () => readonly string[];
  /** Чем одета страница «не вышло»: стили и скрипт темы приложения. */
  readonly page: {
    readonly title: string;
    readonly sheet: string;
    readonly theme: { readonly text: string; readonly hash: string };
  };
  readonly now?: () => number;
  /**
   * Обещание начатого `signIn.person`: срок ответа выйдет раньше, чем оно
   * кончится, и остановка сервера ждёт его по этому полю.
   */
  readonly asked?: (person: Promise<unknown>) => void;
  /** Сроки — для тестов. */
  readonly limits?: {
    readonly exchangeMs?: number;
    readonly personMs?: number;
  };
};

/** Подменить Telegram можно только петлёй: там же берутся ключи и `iss`. */
const telegramOrigin = (given: string | undefined): string => {
  if (given === undefined) return TELEGRAM_ORIGIN;
  const url = URL.canParse(given) ? new URL(given) : undefined;
  if (
    url === undefined ||
    url.origin !== given ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !LOOPBACK.includes(url.hostname)
  ) {
    // Значение в текст не идёт: в нём бывает чужое.
    throw new Error(
      'signIn.telegram: только подставной Telegram на петле — http://127.0.0.1:<порт> или http://localhost:<порт>',
    );
  }
  return given;
};

const redirect = (location: string, cookies: readonly string[]): Response => {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
};

/**
 * Вход через Telegram: уход (`enter`), возврат (`back`) и страница «не вышло»
 * (`out`). Отказ по умолчанию: непонятное — «не вошёл», наружу не бросает.
 * Источник `POST` проверяет сервер до `enter`. Один процесс — свои обмены.
 * @see ./telegram-entry.test.ts
 */
export class TelegramEntry {
  private readonly telegram: string;
  private readonly keys: TelegramKeys;
  private readonly now: () => number;
  private readonly exchangeMs: number;
  private readonly personMs: number;
  private readonly name: string;
  /** Отпечаток попытки → исход её возврата. */
  private readonly returns = new Map<
    string,
    { readonly outcome: Promise<Outcome>; readonly at: number }
  >();
  private pending = 0;

  /** Негодное поле `signIn` — бросок: собирай до старта сервера. */
  constructor(private readonly spec: TelegramEntrySpec) {
    this.telegram = telegramOrigin(spec.signIn.telegram);
    for (const field of ['clientId', 'clientSecret'] as const) {
      // Значение в текст не идёт: среди них секрет.
      if (!spec.signIn[field]) throw new Error(`signIn.${field}: пусто`);
    }
    this.now = spec.now ?? Date.now;
    this.keys = new TelegramKeys(this.telegram, this.now);
    this.exchangeMs = spec.limits?.exchangeMs ?? EXCHANGE_MS;
    this.personMs = spec.limits?.personMs ?? PERSON_MS;
    this.name = attemptCookie(spec.cookie);
  }

  /** `form-action` страниц с формой входа: переход после неё — тоже форма. */
  get formAction(): string {
    return `'self' ${this.telegram}`;
  }

  /** Сколько секунд может идти возврат: дольше срока простоя сервера. */
  get patienceS(): number {
    return Math.ceil((this.exchangeMs + this.personMs) / 1000) + 10;
  }

  /** `POST /_enter` своего источника `from`: cookie попытки и уход. */
  enter(request: Request, from: string): Response {
    const to = new URL(request.url).searchParams.get('to');
    // Только источник запроса: там cookie попытки, туда и возвращаться.
    const place = ownPlace(to ?? request.headers.get('referer'), [from]);
    // Cookie `Strict` есть только здесь, на своей форме: на возврате её нет.
    const [held, second] = cookiesOf(
      request.headers.get('cookie'),
      this.spec.cookie,
    );
    const prior =
      held === undefined || second !== undefined ? undefined : hashOf(held);
    const attempt = newAttempt(place, this.now(), prior);
    const auth = new URL('/auth', this.telegram);
    auth.search = String(
      new URLSearchParams({
        client_id: this.spec.signIn.clientId,
        redirect_uri: this.redirectUri(place),
        response_type: 'code',
        scope: 'openid profile',
        state: attempt.state,
        nonce: attempt.nonce,
        code_challenge: challengeOf(attempt),
        code_challenge_method: 'S256',
      }),
    );
    return redirect(auth.href, [
      attemptSetCookie(this.name, attempt, this.spec.secure),
    ]);
  }

  /** `GET /_enter/back`. Только `GET`: `HEAD` сжёг бы код. */
  async back(request: Request): Promise<Response> {
    const started = this.now();
    const query = new URL(request.url).searchParams;
    const held = readAttempt(request.headers.get('cookie'), this.name);
    const roots = this.roots(request);
    if (held === undefined || query.get('state') !== held.attempt.state) {
      // Чужой возврат начатую попытку не стирает.
      this.report(
        { why: 'lost', step: held === undefined ? 'attempt' : 'state' },
        started,
      );
      return this.lead('lost', ownPlace(null, roots), []);
    }
    const spent = attemptSetCookie(this.name, undefined, this.spec.secure);
    const place = ownPlace(held.attempt.place, roots);
    const outcome = await this.returned(held, query, place, started);
    if (outcome.why !== 'done') return this.lead(outcome.why, place, [spent]);
    const { passCookie, signIn } = this.spec;
    return redirect(place, [
      passCookie(outcome.pass, signIn.passes.ttlS),
      spent,
    ]);
  }

  /** `GET /_enter/out?why=&to=` — страница без своего скрипта. */
  out(request: Request): Response {
    const query = new URL(request.url).searchParams;
    const parsed = v.safeParse(WHY, query.get('why'));
    const why = parsed.success ? parsed.output : 'lost';
    const place = ownPlace(query.get('to'), this.roots(request));
    const { words } = this.spec.signIn;
    const { title, sheet, theme } = this.spec.page;
    const { heading, text } = words.outcomes[why];
    const html = Bun.escapeHTML;
    const enter = `${ENTRY_PATHS.enter}?${new URLSearchParams({ to: place })}`;
    // Кого приложение не пускает, тому входить ещё раз незачем.
    const again =
      why === 'unknown'
        ? ''
        : `<form method="post" action="${html(enter)}"><button type="submit" class="dmg-go">${html(words.again)}</button></form><p class="dmg-sub">${html(words.leaving)}</p>`;
    return new Response(
      `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${html(title)}</title><script>${theme.text}</script><link rel="stylesheet" href="${sheet}"></head><body><main class="app-lost"><h1 class="dmg-say">${html(heading)}</h1><p class="dmg-sub">${html(text)}</p>${again}<a class="dmg-alt" href="${html(place)}">${html(words.open)}</a></main></body></html>`,
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': `default-src 'none'; script-src ${theme.hash}; style-src 'self'; img-src 'self'; font-src 'self'; form-action ${this.formAction}; base-uri 'none'; frame-ancestors 'none'`,
          // При `no-referrer` форма пришлёт `Origin: null` и получит 403.
          'Referrer-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  /**
   * Свои источники, первым — корень, когда места нет: домен, а без него тот,
   * на котором пришёл запрос.
   */
  private roots(request: Request): readonly string[] {
    const origins = this.spec.origins();
    if (this.spec.domain !== undefined) return origins;
    const host = request.headers.get('host');
    const here = origins.filter((origin) => new URL(origin).host === host);
    return [...here, ...origins];
  }

  private redirectUri(place: string): string {
    return new URL(ENTRY_PATHS.back, place).href;
  }

  private lead(
    why: SignInWhy,
    place: string,
    cookies: readonly string[],
  ): Response {
    const query = new URLSearchParams({ why, to: place });
    return redirect(`${ENTRY_PATHS.out}?${query}`, cookies);
  }

  /** Исход возврата с годной попыткой; второй запрос ждёт тот же. */
  private returned(
    { attempt, digest }: HeldAttempt,
    query: URLSearchParams,
    place: string,
    started: number,
  ): Promise<Outcome> {
    for (const [key, { at }] of this.returns) {
      if (started - at > HOLD_MS) this.returns.delete(key);
    }
    // Ключ — вся cookie, а не `state`: знающий `state` чужой исход не получит.
    const known = this.returns.get(digest);
    if (known !== undefined) return known.outcome;
    const refused = (outcome: Outcome): Promise<Outcome> => {
      this.report(outcome, started);
      return Promise.resolve(outcome);
    };
    if (started - attempt.at > ATTEMPT_TTL_MS) {
      return refused({ why: 'late', step: 'age' });
    }
    const error = query.get('error');
    if (error !== null) {
      return refused({
        why: error === 'access_denied' ? 'denied' : 'ours',
        step: 'callback',
        ...(OAUTH_ERRORS.includes(error) ? { error } : {}),
      });
    }
    const code = query.get('code');
    if (!code) return refused({ why: 'ours', step: 'callback' });
    if (this.pending >= MAX_PENDING) {
      return refused({ why: 'silent', step: 'pending' });
    }
    this.pending += 1;
    const outcome = this.exchange(code, attempt, place)
      // Только удавшийся вход снимает прежний, и до ответа.
      .then((result) => {
        if (result.why === 'done') this.replace(attempt.prior);
        return result;
      })
      // Текст броска не пишется: в нём бывают пропуск и имя.
      .catch((): Outcome => ({ why: 'ours', step: 'thrown' }))
      .then((result) => {
        this.pending -= 1;
        this.report(result, started);
        return result;
      });
    this.returns.set(digest, { outcome, at: started });
    return outcome;
  }

  /** Прежний пропуск этого браузера больше не действует. */
  private replace(prior: string | undefined): void {
    if (prior === undefined) return;
    const { passes } = this.spec.signIn;
    // Не пропуск вошедшего (гость, стёртый) — закрывать нечего.
    if (passes.removeHash(prior)) this.spec.replaced(prior);
  }

  /** Код → токен → человек приложения → пропуск. */
  private async exchange(
    code: string,
    attempt: HeldAttempt['attempt'],
    place: string,
  ): Promise<Outcome> {
    const { clientId, clientSecret } = this.spec.signIn;
    const signal = AbortSignal.timeout(this.exchangeMs);
    let status: number;
    let text: string;
    try {
      const answer = await fetch(`${this.telegram}/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.redirectUri(place),
          code_verifier: attempt.verifier,
        }),
        redirect: 'error',
        signal,
      });
      status = answer.status;
      text = await answer.text();
    } catch {
      return { why: 'silent', step: 'exchange' };
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    const read = v.safeParse(TokenAnswer, body);
    const { error, id_token: token } = read.success ? read.output : {};
    const refused = (why: SignInWhy): Outcome => ({
      why,
      step: 'exchange',
      status,
      ...(typeof error === 'string' && OAUTH_ERRORS.includes(error)
        ? { error }
        : {}),
    });
    // Отказ — поле `error` при любом статусе: неверный код приходит с 200.
    if (error === 'invalid_grant') {
      return refused('late');
    }
    if (status >= 500) return refused('silent');
    if (error !== undefined || status !== 200 || typeof token !== 'string') {
      return refused('ours');
    }
    const checked = await this.keys.verify(
      token,
      { clientId, nonce: attempt.nonce },
      signal,
    );
    if (!checked.ok) {
      return checked.why === 'silent'
        ? { why: 'silent', step: 'keys' }
        : { why: 'ours', step: checked.step };
    }
    return this.identify(checked.person);
  }

  /** Спросить приложение, кто это. Опоздавший ответ пропуска не выдаёт. */
  private async identify(who: TelegramPerson): Promise<Outcome> {
    const { signIn } = this.spec;
    const late = Promise.withResolvers<{ readonly kind: 'busy' }>();
    const timer = setTimeout(
      () => late.resolve({ kind: 'busy' }),
      this.personMs,
    );
    let answer: unknown;
    const before = signIn.passes.revocations;
    try {
      const asked = (async () => signIn.person(who))();
      this.spec.asked?.(asked);
      answer = await Promise.race([asked, late.promise]);
    } catch {
      return { why: 'ours', step: 'person' };
    } finally {
      clearTimeout(timer);
    }
    const person = v.safeParse(Person, answer);
    if (!person.success) return { why: 'ours', step: 'person' };
    if (person.output.kind !== 'known') {
      return { why: person.output.kind, step: 'person' };
    }
    // Отозвали, пока узнавали: ответ мог устареть. До выдачи нет `await`.
    if (signIn.passes.revocations !== before) {
      return { why: 'busy', step: 'revoked' };
    }
    return { why: 'done', pass: signIn.passes.issue(person.output.uuid) };
  }

  /** Только исход, шаг, статус, код OAuth и миллисекунды. */
  private report(outcome: Outcome, started: number): void {
    const meta = {
      why: outcome.why,
      ...('step' in outcome ? { step: outcome.step } : {}),
      ...('status' in outcome ? { status: outcome.status } : {}),
      ...('error' in outcome ? { error: outcome.error } : {}),
      ms: this.now() - started,
    };
    const { logger } = this.spec;
    if (outcome.why === 'done') logger.info(LOG_SOURCE, 'вход', meta);
    else if (outcome.why === 'ours') {
      logger.error(LOG_SOURCE, 'вход не удался', meta);
    } else logger.warn(LOG_SOURCE, 'вход не удался', meta);
  }
}
