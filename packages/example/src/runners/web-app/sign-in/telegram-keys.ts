import * as v from 'valibot';
import { type Jwk, type TokenStep, verifyIdToken } from './id-token';
import type { TelegramPerson } from './sign-in.types';

/** Адрес Telegram — константа: discovery не читаем. Он же `iss` токена. */
export const TELEGRAM_ORIGIN = 'https://oauth.telegram.org';

/** Ключи в памяти — не дольше суток. */
const KEYS_TTL_MS = 24 * 60 * 60 * 1000;
/** Свой срок запроса: вызывающий, что не дождался, общий запрос не рвёт. */
const FETCH_MS = 10_000;

const Jwks = v.object({
  keys: v.pipe(v.array(v.record(v.string(), v.unknown())), v.minLength(1)),
});

export type TokenCheck =
  | { readonly ok: true; readonly person: TelegramPerson }
  /** Ключи не прочитались: пропускать без проверки нельзя. */
  | { readonly ok: false; readonly why: 'silent' }
  | { readonly ok: false; readonly why: 'ours'; readonly step: TokenStep };

type Held = { readonly keys: readonly Jwk[]; readonly at: number };

/** `undefined` — срок вызывающего вышел раньше ответа. */
const within = async <T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T | undefined> => {
  if (signal.aborted) return undefined;
  const gone = Promise.withResolvers<undefined>();
  const abort = () => gone.resolve(undefined);
  signal.addEventListener('abort', abort, { once: true });
  try {
    return await Promise.race([work, gone.promise]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
};

/**
 * Ключи подписи Telegram и проверка токена по ним. Незнакомый `kid` —
 * перечитать не больше раза за проверку; одновременные проверки ждут один
 * запрос; неудача не запоминается.
 * @see ./telegram-keys.test.ts
 */
export class TelegramKeys {
  private held: Held | undefined;
  private reading: Promise<readonly Jwk[] | undefined> | undefined;

  constructor(
    private readonly origin: string = TELEGRAM_ORIGIN,
    private readonly now: () => number = Date.now,
  ) {}

  /** `signal` — срок вызывающего: вышел — `silent`. Не бросает. */
  async verify(
    token: string,
    expect: { readonly clientId: string; readonly nonce: string },
    signal: AbortSignal,
  ): Promise<TokenCheck> {
    const check = (keys: readonly Jwk[]) =>
      verifyIdToken(token, {
        ...expect,
        keys,
        issuer: this.origin,
        nowS: Math.floor(this.now() / 1000),
      });
    const held =
      this.held !== undefined && this.now() - this.held.at < KEYS_TTL_MS
        ? this.held.keys
        : undefined;
    // Токен не по форме ключей не стоит: проверяем без них.
    const early = await check(held ?? []);
    let result = early;
    if (!early.ok && early.step === 'no-key') {
      const keys = await within(this.read(), signal);
      if (keys === undefined) return { ok: false, why: 'silent' };
      result = await check(keys);
    }
    return result.ok ? result : { ok: false, why: 'ours', step: result.step };
  }

  /** Один запрос на всех, кто ждёт сейчас. */
  private read(): Promise<readonly Jwk[] | undefined> {
    this.reading ??= this.fetchKeys().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  private async fetchKeys(): Promise<readonly Jwk[] | undefined> {
    try {
      const answer = await fetch(`${this.origin}/.well-known/jwks.json`, {
        redirect: 'error',
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!answer.ok) return undefined;
      // Пустое тело в Bun даёт `undefined` без ошибки — его отсеет схема.
      const read = v.safeParse(Jwks, await answer.json());
      if (!read.success) return undefined;
      this.held = { keys: read.output.keys, at: this.now() };
      return read.output.keys;
    } catch {
      return undefined;
    }
  }
}
