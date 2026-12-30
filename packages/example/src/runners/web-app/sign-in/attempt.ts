import * as v from 'valibot';

// Попытка входа живёт в cookie браузера, а не в памяти сервера: перезапуск
// посередине входа не рвёт. Подписи нет — подделать её может только сам
// браузер, поэтому читается она как чужие данные.

/** Столько годна попытка. */
export const ATTEMPT_TTL_MS = 10 * 60 * 1000;
/** Cookie живёт дольше: опоздавшему — «устарело», а не «другой браузер». */
const COOKIE_TTL_S = 60 * 60;

const Secret = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));
const Attempt = v.object({
  state: Secret,
  nonce: Secret,
  verifier: Secret,
  place: v.pipe(v.string(), v.maxLength(1024)),
  at: v.pipe(v.number(), v.finite()),
  /** SHA-256 пропуска, что был у браузера на «Войти»; самого пропуска нет. */
  prior: v.optional(Secret),
});

export type Attempt = v.InferOutput<typeof Attempt>;

/** Прочитанная попытка и отпечаток всей cookie — вместе с `verifier`. */
export type HeldAttempt = {
  readonly attempt: Attempt;
  readonly digest: string;
};

const sha = (text: string): string =>
  new Bun.CryptoHasher('sha256').update(text).digest('base64url');

const random = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

/**
 * Все значения cookie с этим именем. Вокруг пары режутся только пробел и
 * табуляция: `trim()` срезал бы и байт `A0`, и cookie соседа по поддомену с
 * таким именем сошла бы за нашу.
 */
export const cookiesOf = (header: string | null, name: string): string[] =>
  (header ?? '')
    .split(';')
    // Просмотр назад — без квадрата на длинном ряде пробелов.
    .map((pair) => pair.replace(/^[ \t]+|(?<![ \t])[ \t]+$/g, ''))
    .filter((pair) => pair.startsWith(`${name}=`))
    .map((pair) => pair.slice(name.length + 1));

export const newAttempt = (
  place: string,
  at: number,
  prior?: string,
): Attempt => ({
  state: random(),
  nonce: random(),
  verifier: random(),
  place,
  at,
  ...(prior === undefined ? {} : { prior }),
});

/** PKCE S256. */
export const challengeOf = ({ verifier }: Attempt): string => sha(verifier);

/** Имя наследует `__Host-` имени пропуска. */
export const attemptCookie = (passCookie: string): string =>
  `${passCookie}_try`;

/** `Set-Cookie` попытки; без попытки — стереть. `Lax`: придёт с Telegram. */
export const attemptSetCookie = (
  name: string,
  attempt: Attempt | undefined,
  secure: boolean,
): string => {
  const value =
    attempt === undefined
      ? ''
      : Buffer.from(JSON.stringify(attempt)).toString('base64url');
  const age = attempt === undefined ? 0 : COOKIE_TTL_S;
  return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;
};

/** Ровно одно вхождение имени и значение по схеме, иначе `undefined`. */
export const readAttempt = (
  header: string | null,
  name: string,
): HeldAttempt | undefined => {
  const [value, second] = cookiesOf(header, name);
  if (value === undefined || second !== undefined) return undefined;
  try {
    const read = v.safeParse(
      Attempt,
      JSON.parse(Buffer.from(value, 'base64url').toString()),
    );
    return read.success
      ? { attempt: read.output, digest: sha(value) }
      : undefined;
  } catch {
    return undefined;
  }
};
