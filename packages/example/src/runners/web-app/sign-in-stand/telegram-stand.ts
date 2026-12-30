// Подставной Telegram: те же адреса и ответы, что описаны в
// https://core.telegram.org/bots/telegram-login. Наружу не смотрит (127.0.0.1).
// Поле `mode` портит ответ — для проверки отказов. Не для прода.

export type StandMode =
  | 'good'
  | 'es256'
  | 'no-nonce' // не вернуть nonce
  | 'bad-nonce'
  | 'bad-iss'
  | 'bad-aud'
  | 'expired'
  | 'bad-signature'
  | 'alg-none'
  | 'no-id'
  | 'id-number' // id числом, как в документации
  | 'new-key' // ключ сменился, kid новый
  | 'silent' // /token не отвечает
  | 'down'; // /token отвечает 502

const b64 = (value: string | ArrayBuffer) =>
  Buffer.from(value as string).toString('base64url');
const sha = (text: string) =>
  new Bun.CryptoHasher('sha256').update(text).digest('base64url');
const RSA = {
  name: 'RSASSA-PKCS1-v1_5',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-256',
};
const EC = { name: 'ECDSA', namedCurve: 'P-256' };

export type StandPerson = {
  readonly id: number;
  readonly name: string;
  readonly nick: string;
};

export const PERSON: StandPerson = {
  id: 987654321,
  name: 'Анна Тестова',
  nick: 'anna_t',
};
const CODE_TTL_MS = 60_000;

export const startStand = async (client: {
  readonly id: string;
  readonly secret: string;
  readonly redirect: string | readonly string[];
  /** Кем можно войти на странице `/auth`; нет — один `PERSON`. */
  readonly people?: readonly StandPerson[];
}) => {
  const pair = (kind: typeof RSA | typeof EC) =>
    crypto.subtle.generateKey(kind, true, [
      'sign',
      'verify',
    ]) as Promise<CryptoKeyPair>;
  let rsa = await pair(RSA);
  let rsaKid = 'oidc-1';
  const ec = await pair(EC);
  type Issued = {
    challenge: string;
    nonce: string | null;
    at: number;
    redirect: string;
    person: StandPerson;
  };
  const codes = new Map<string, Issued>();
  const stopped = Promise.withResolvers<void>();
  const stand = {
    mode: 'good' as StandMode,
    /**
     * Адрес возврата: приложение узнаёт свой порт после старта. Список — у
     * приложения с несколькими источниками.
     */
    redirect: client.redirect as string | readonly string[],
    /** Сколько `/token` думает перед ответом. */
    delayMs: 0,
    tokenCalls: 0,
    keyCalls: 0,
  };

  const jwks = async () => ({
    keys: [
      {
        ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)),
        kid: rsaKid,
        use: 'sig',
      },
      {
        ...(await crypto.subtle.exportKey('jwk', ec.publicKey)),
        alg: 'ES256',
        kid: 'oidc-es256-1',
        use: 'sig',
      },
    ],
  });

  const idToken = async (
    issuer: string,
    { nonce, person }: Pick<Issued, 'nonce' | 'person'>,
  ) => {
    const { mode } = stand;
    if (mode === 'new-key') {
      rsa = await pair(RSA);
      rsaKid = `oidc-${stand.tokenCalls + 1}`;
    }
    const now = Math.floor(Date.now() / 1000);
    const es = mode === 'es256';
    const alg = es ? 'ES256' : mode === 'alg-none' ? 'none' : 'RS256';
    const claims = {
      iss: mode === 'bad-iss' ? 'https://evil.example' : issuer,
      aud: mode === 'bad-aud' ? '1' : client.id,
      sub: '1234123412341234123',
      iat: now,
      exp: mode === 'expired' ? now - 3600 : now + 30,
      // Настоящий Telegram отдаёт id строкой, family_name — пустой строкой.
      ...(mode === 'no-id'
        ? {}
        : { id: mode === 'id-number' ? person.id : String(person.id) }),
      name: person.name,
      given_name: person.name,
      family_name: '',
      preferred_username: person.nick,
      ...(mode === 'no-nonce'
        ? {}
        : { nonce: mode === 'bad-nonce' ? 'other' : nonce }),
    };
    const head = { alg, kid: es ? 'oidc-es256-1' : rsaKid, typ: 'JWT' };
    const text = `${b64(JSON.stringify(head))}.${b64(JSON.stringify(claims))}`;
    const sign = await crypto.subtle.sign(
      es ? { name: 'ECDSA', hash: 'SHA-256' } : RSA.name,
      es ? ec.privateKey : rsa.privateKey,
      new TextEncoder().encode(mode === 'bad-signature' ? `${text}x` : text),
    );
    return `${text}.${b64(sign)}`;
  };

  const auth = (query: URLSearchParams): Response => {
    if (
      query.get('client_id') !== client.id ||
      ![stand.redirect].flat().includes(query.get('redirect_uri') ?? '') ||
      query.get('response_type') !== 'code' ||
      query.get('code_challenge_method') !== 'S256'
    ) {
      return new Response('bad request', { status: 400 });
    }
    const redirect = query.get('redirect_uri') ?? '';
    const back = (extra: Record<string, string>) => {
      const to = new URL(redirect);
      to.search = String(
        new URLSearchParams({ ...extra, state: query.get('state') ?? '' }),
      );
      return to.href.replaceAll('&', '&amp;');
    };
    // Ссылка на человека — свой код; первая несёт `id="yes"`.
    const links = (client.people ?? [PERSON]).map((person, at) => {
      const code = crypto.randomUUID();
      codes.set(code, {
        challenge: query.get('code_challenge') ?? '',
        nonce: query.get('nonce'),
        at: Date.now(),
        redirect,
        person,
      });
      const id = at === 0 ? ' id="yes"' : '';
      return `<p><a${id} href="${back({ code })}" data-person="${person.id}">Войти как ${Bun.escapeHTML(person.name)}</a></p>`;
    });
    // Настоящий Telegram при отказе не возвращает вовсе: человек остаётся на
    // его странице. `access_denied` — по RFC 6749, 4.1.2.1.
    return new Response(
      `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Подставной Telegram</title>
<style>body{font:1.125rem/1.4 system-ui,sans-serif;padding:1rem}a{display:inline-block;padding:.75rem 0}p{margin:0}</style>
<h1>Подставной Telegram</h1>
${links.join('\n')}
<p><a id="no" href="${back({ error: 'access_denied' })}">Отказаться</a></p>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  };

  const token = async (request: Request): Promise<Response> => {
    stand.tokenCalls += 1;
    await Bun.sleep(stand.delayMs);
    if (stand.mode === 'silent') await stopped.promise;
    if (stand.mode === 'silent' || stand.mode === 'down') {
      return new Response('', { status: 502 });
    }
    const form = new URLSearchParams(await request.text());
    const basic = `Basic ${btoa(`${client.id}:${client.secret}`)}`;
    if (request.headers.get('authorization') !== basic) {
      return Response.json({ error: 'invalid_client' }, { status: 401 });
    }
    const code = form.get('code') ?? '';
    const issued = codes.get(code);
    codes.delete(code);
    if (
      issued === undefined ||
      Date.now() - issued.at > CODE_TTL_MS ||
      form.get('grant_type') !== 'authorization_code' ||
      form.get('redirect_uri') !== issued.redirect ||
      sha(form.get('code_verifier') ?? '') !== issued.challenge
    ) {
      // Статус 200, как у настоящего: ошибка только в теле.
      return Response.json({ error: 'invalid_grant' });
    }
    return Response.json({
      access_token: 'stand-access',
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'openid profile',
      id_token: await idToken(new URL(request.url).origin, issued),
    });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === '/.well-known/jwks.json') {
        stand.keyCalls += 1;
        return Response.json(await jwks());
      }
      if (url.pathname === '/auth') return auth(url.searchParams);
      if (url.pathname === '/token' && request.method === 'POST') {
        return token(request);
      }
      return new Response('', { status: 404 });
    },
  });

  return Object.assign(stand, {
    origin: `http://${server.hostname}:${server.port}`,
    stop: async () => {
      stopped.resolve();
      await server.stop(true);
    },
  });
};
