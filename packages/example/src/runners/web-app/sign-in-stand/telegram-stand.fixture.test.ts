// Общее для тестов входа: пройти подставной Telegram как браузер и сервер.
import type { startStand } from './telegram-stand';

export const STAND_CLIENT = {
  id: '42',
  secret: 'stand-secret',
  redirect: 'http://localhost:1/_enter/back',
};

const sha = (text: string) =>
  new Bun.CryptoHasher('sha256').update(text).digest('base64url');

export const standTokens = (stand: Awaited<ReturnType<typeof startStand>>) => {
  const code = async (nonce = 'n') => {
    const verifier = crypto.randomUUID();
    const query = new URLSearchParams({
      client_id: STAND_CLIENT.id,
      redirect_uri: STAND_CLIENT.redirect,
      response_type: 'code',
      scope: 'openid profile',
      state: 's',
      nonce,
      code_challenge: sha(verifier),
      code_challenge_method: 'S256',
    });
    const page = await (await fetch(`${stand.origin}/auth?${query}`)).text();
    const link = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';
    const back = new URL(link.replaceAll('&amp;', '&'));
    return { code: back.searchParams.get('code') ?? '', verifier };
  };

  const exchange = (
    code: string,
    verifier: string,
    secret: string = STAND_CLIENT.secret,
    signal?: AbortSignal,
  ) =>
    fetch(`${stand.origin}/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${STAND_CLIENT.id}:${secret}`)}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: STAND_CLIENT.redirect,
        code_verifier: verifier,
      }),
      ...(signal === undefined ? {} : { signal }),
    });

  /** `id_token` за один проход: текущим `mode` стенда. */
  const token = async (nonce = 'n'): Promise<string> => {
    const issued = await code(nonce);
    const answer = await exchange(issued.code, issued.verifier);
    const body = (await answer.json()) as { id_token: string };
    return body.id_token;
  };

  return { code, exchange, token };
};

/**
 * `GET` своими байтами: `fetch` не даёт послать в заголовке одиночный байт A0.
 * Тело ответа; `cookie` уходит в latin1 — знак `\u00a0` одним байтом.
 */
export const rawGet = async (
  port: number,
  path: string,
  cookie: string,
): Promise<string> => {
  const chunks: Buffer[] = [];
  const done = Promise.withResolvers<void>();
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      data: (_, chunk) => void chunks.push(Buffer.from(chunk)),
      close: () => done.resolve(),
      error: (_, error) => done.reject(error),
    },
  });
  socket.write(
    Buffer.from(
      `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`,
      'latin1',
    ),
  );
  await done.promise;
  const answer = Buffer.concat(chunks).toString();
  return answer.slice(answer.indexOf('\r\n\r\n') + 4);
};
