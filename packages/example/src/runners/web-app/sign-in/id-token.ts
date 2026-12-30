import * as v from 'valibot';
import type { TelegramPerson } from './sign-in.types';

/** Шаг проверки, на котором отказано: он идёт в лог, значения токена — нет. */
export type TokenStep =
  | 'shape' // не три части base64url, не объект, есть `crit`
  | 'alg' // алгоритм не из списка или не тот, что у ключа
  | 'no-key' // ключа с таким `kid` нет
  | 'signature'
  | 'iss'
  | 'aud'
  | 'exp'
  | 'nonce'
  | 'no-id';

export type Verified =
  | { readonly ok: true; readonly person: TelegramPerson }
  | { readonly ok: false; readonly step: TokenStep };

/** Ключ из JWKS: чужие данные, в импорт идут только нужные поля. */
export type Jwk = Readonly<Record<string, unknown>>;

/** Допуск на расхождение часов, секунды. */
const SKEW_S = 60;
const MAX_NAME = 256;
const B64URL = /^[A-Za-z0-9_-]+$/;

const ALGS = {
  RS256: {
    kty: 'RSA',
    fields: ['n', 'e'],
    key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    verify: { name: 'RSASSA-PKCS1-v1_5' },
  },
  ES256: {
    kty: 'EC',
    fields: ['crv', 'x', 'y'],
    key: { name: 'ECDSA', namedCurve: 'P-256' },
    verify: { name: 'ECDSA', hash: 'SHA-256' },
  },
} as const;

const Alg = v.picklist(['RS256', 'ES256']);
const Exp = v.pipe(v.number(), v.finite());
// В документации `id` — число, настоящий Telegram отдаёт строку.
const Id = v.pipe(
  v.union([
    v.pipe(v.string(), v.regex(/^[1-9]\d{0,15}$/), v.transform(Number)),
    v.number(),
  ]),
  v.safeInteger(),
  v.minValue(1),
);
const Name = v.string();
const NoNick = v.union([v.null(), v.literal('')]);
const Nick = v.pipe(v.string(), v.regex(/^\w{1,32}$/));

const object = (part: string): Record<string, unknown> | undefined => {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.from(part, 'base64url'),
    );
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

const personOf = (
  id: number,
  claims: Record<string, unknown>,
): TelegramPerson => {
  const { name, preferred_username: nick } = claims;
  const username = v.is(NoNick, nick)
    ? null
    : v.is(Nick, nick)
      ? nick
      : undefined;
  return {
    id,
    ...(v.is(Name, name)
      ? { name: [...name].slice(0, MAX_NAME).join('') }
      : {}),
    ...(username === undefined ? {} : { username }),
  };
};

const signed = async (
  alg: v.InferOutput<typeof Alg>,
  key: Jwk,
  text: string,
  signature: string,
): Promise<boolean> => {
  const spec = ALGS[alg];
  // Только нужные поля: чужие `key_ops` и `ext` импорту мешают.
  const jwk: Record<string, unknown> = { kty: spec.kty };
  for (const field of spec.fields) jwk[field] = key[field];
  try {
    const imported = await crypto.subtle.importKey(
      'jwk',
      jwk,
      spec.key,
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      spec.verify,
      imported,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(text),
    );
  } catch {
    return false;
  }
};

/**
 * Проверка `id_token` на WebCrypto. Порядок: форма → заголовок → ключ по `kid`
 * → подпись → поля; до верной подписи полям не верят. Не бросает.
 * @see ./id-token.test.ts
 */
export const verifyIdToken = async (
  token: string,
  expect: {
    readonly keys: readonly Jwk[];
    readonly issuer: string;
    readonly clientId: string;
    readonly nonce: string;
    readonly nowS: number;
  },
): Promise<Verified> => {
  const refused = (step: TokenStep): Verified => ({ ok: false, step });
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => B64URL.test(part))) {
    return refused('shape');
  }
  const [head = '', body = '', signature = ''] = parts;
  const header = object(head);
  if (header === undefined || 'crit' in header) return refused('shape');
  const { alg, kid } = header;
  if (!v.is(Alg, alg)) return refused('alg');
  const key =
    typeof kid === 'string'
      ? expect.keys.find((candidate) => candidate.kid === kid)
      : undefined;
  if (key === undefined) return refused('no-key');
  if (key.kty !== ALGS[alg].kty || (key.alg ?? alg) !== alg) {
    return refused('alg');
  }
  if (!(await signed(alg, key, `${head}.${body}`, signature))) {
    return refused('signature');
  }
  const claims = object(body);
  if (claims === undefined) return refused('shape');
  if (claims.iss !== expect.issuer) return refused('iss');
  if (claims.aud !== expect.clientId) return refused('aud');
  const { exp, id } = claims;
  if (!v.is(Exp, exp) || exp + SKEW_S <= expect.nowS) return refused('exp');
  // Настоящий Telegram `nonce` возвращает: другой или без него — отказ.
  if (claims.nonce !== expect.nonce) return refused('nonce');
  const number = v.safeParse(Id, id);
  if (!number.success) return refused('no-id');
  return { ok: true, person: personOf(number.output, claims) };
};
