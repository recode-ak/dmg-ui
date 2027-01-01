import { afterEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { InProcEventBus } from 'dmg-core/app';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { ExampleCallers } from '../../web/server/example-callers';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { PersonPasses } from '../sign-in/person-passes';
import type { SignInPerson } from '../sign-in/sign-in.types';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import { startStand } from '../sign-in-stand/telegram-stand';
import { STAND_CLIENT } from '../sign-in-stand/telegram-stand.fixture.test';
import { pageAssets } from './page-assets';
import { servePage } from './page-server';

// Вход на `servePage` с подставным Telegram: адреса, политика, весь путь.

const tmp = useTempDir('page-server-entry-');
const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const [anna] = EXAMPLE_PEOPLE;
const ANNA = anna?.uuid ?? '';
const DOMAIN = 'https://school.example';

const built = pageAssets({
  entry: resolve(import.meta.dir, '../client/main.ts'),
  sheets: [resolve(import.meta.dir, '../client/app.css')],
});

const standUp = async () => {
  const stand = await startStand(STAND_CLIENT);
  stops.push(() => stand.stop());
  return stand;
};

const serve = async ({
  signIn = true,
  telegram,
  origin: domain,
  port = 0,
  person = async (): Promise<SignInPerson> => ({ kind: 'known', uuid: ANNA }),
  off = () => {},
}: {
  signIn?: boolean;
  telegram?: string | undefined;
  origin?: string;
  port?: number;
  person?: () => Promise<SignInPerson>;
  off?: () => void;
} = {}) => {
  const logger = new MemoryLogger();
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [ANNA] },
    context,
  );
  const passes = PersonPasses.open(join(tmp().path, 'passes.db'));
  stops.push(() => passes.close());
  const cookie = domain === undefined ? 'example_pass' : '__Host-pass';
  const server = await servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    callers: new ExampleCallers(example.callers),
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger,
    passes: {
      cookie,
      person: async () => undefined,
      issue: async () => undefined,
    },
    assets: await built,
    ...(signIn
      ? {
          signIn: {
            clientId: STAND_CLIENT.id,
            clientSecret: STAND_CLIENT.secret,
            person,
            passes,
            words: SIGN_IN_WORDS,
            ...(telegram === undefined ? {} : { telegram }),
          },
        }
      : {}),
    ...(domain === undefined ? {} : { origin: domain }),
    title: 'Задачи',
    port,
    off,
  });
  let running = true;
  const stop = async () => {
    if (running) await server.stop();
    running = false;
  };
  stops.push(stop);
  const origin = `http://127.0.0.1:${server.port}`;
  const ask = (
    path: string,
    {
      method = 'GET',
      cookies,
      from = method === 'POST' ? origin : null,
      referer,
    }: {
      method?: string;
      cookies?: string;
      from?: string | null;
      referer?: string;
    } = {},
  ) =>
    fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(cookies === undefined ? {} : { Cookie: cookies }),
        ...(from === null ? {} : { Origin: from }),
        ...(referer === undefined ? {} : { Referer: referer }),
      },
    });
  return { server, origin, ask, logger, passes, stop };
};

/** Браузер: «Войти», подтверждение на подставном; дальше — возврат. */
const toTelegram = async (
  s: Awaited<ReturnType<typeof serve>>,
  stand: Awaited<ReturnType<typeof startStand>>,
  referer = `${s.origin}/announcements`,
) => {
  stand.redirect = `${s.origin}/_enter/back`;
  const sent = await s.ask('/_enter', { method: 'POST', referer });
  const cookie = (sent.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const page = await (await fetch(sent.headers.get('location') ?? '')).text();
  const link = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';
  const url = new URL(link.replaceAll('&amp;', '&'));
  return { cookie, back: `${url.pathname}${url.search}` };
};

const passOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('example_pass='))
    ?.split(';')[0];

/** Один `GET` без повторов: всё, что сервер прислал до закрытия. */
const overSocket = async (port: number, path: string, cookie: string) => {
  const done = Promise.withResolvers<string>();
  let text = '';
  await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      open: (socket) => {
        socket.write(
          `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`,
        );
      },
      data: (socket, data) => {
        text += data.toString();
        if (text.includes('\r\n\r\n')) socket.end();
      },
      close: () => done.resolve(text),
    },
  });
  return done.promise;
};

/**
 * Таймер со сроком `ms` не идёт сам: сработает по `fire`. Остальные — обычные.
 */
const heldTimer = (ms: number) => {
  const real = globalThis.setTimeout;
  let held: (() => void) | undefined;
  globalThis.setTimeout = ((run: () => void, delay?: number) => {
    if (delay !== ms) return real(run, delay);
    held = run;
    return real(() => {}, delay);
  }) as typeof setTimeout;
  return {
    fire: () => {
      if (held === undefined) throw new Error('таймер не заведён');
      held();
    },
    restore: () => {
      globalThis.setTimeout = real;
    },
  };
};

describe('вход на servePage', () => {
  it('весь путь: 303 на место, пропуск Strict, /_me — вошедший', async () => {
    const stand = await standUp();
    const s = await serve({ telegram: stand.origin });
    const { cookie, back } = await toTelegram(s, stand);

    const sent = await s.ask(back, { cookies: cookie });

    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(`${s.origin}/announcements`);
    expect(sent.headers.getSetCookie()).toEqual([
      `${passOf(sent)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000`,
      'example_pass_try=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
    ]);
    const me = await s.ask('/_me', { cookies: passOf(sent) ?? '' });
    expect(await me.json()).toEqual({ who: 'user', uuid: ANNA });
  });

  it('сервер поднят заново между шагами — вход завершён', async () => {
    const stand = await standUp();
    const first = await serve({ telegram: stand.origin });
    const { cookie, back } = await toTelegram(first, stand);
    await first.stop();

    const second = await serve({
      telegram: stand.origin,
      port: Number(first.server.port),
    });
    const sent = await second.ask(back, { cookies: cookie });

    expect(sent.headers.get('location')).toBe(`${first.origin}/announcements`);
    expect(passOf(sent)).toBeDefined();
  });

  it('обмен и person вместе дольше простоя сервера — ответ всё же приходит', async () => {
    const stand = await standUp();
    stand.delayMs = 5000;
    const person = Promise.withResolvers<SignInPerson>();
    const s = await serve({
      telegram: stand.origin,
      person: () => person.promise,
    });
    const { cookie, back } = await toTelegram(s, stand);

    // Голым сокетом: `fetch` обрыв повторил бы сам и спрятал бы его.
    const answer = await overSocket(Number(s.server.port), back, cookie);

    expect(answer).toStartWith('HTTP/1.1 303');
    expect(answer).toContain('/_enter/out?why=busy&');
    // Остановка ждёт само обещание.
    person.resolve({ kind: 'busy' });
  }, 30_000);

  it('person дольше срока: busy уже отвечен, а stop() и off ждут само обещание', async () => {
    const stand = await standUp();
    const events: string[] = [];
    const asking = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<SignInPerson>();
    const s = await serve({
      telegram: stand.origin,
      person: () => {
        asking.resolve();
        return answer.promise;
      },
      off: () => {
        events.push('off');
      },
    });
    const { cookie, back } = await toTelegram(s, stand);
    const deadline = heldTimer(10_000);
    try {
      const sent = s.ask(back, { cookies: cookie });
      await asking.promise;
      deadline.fire();
      expect((await sent).headers.get('location')).toContain(
        '/_enter/out?why=busy&',
      );
    } finally {
      deadline.restore();
    }
    const stopped = s.stop().then(() => events.push('stopped'));
    // Несколько оборотов цикла: серверу сокетов ждать уже некого.
    for (let turn = 0; turn < 20; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(events).toEqual([]);
    answer.reject(new Error('поздний отказ'));
    await stopped;
    expect(events).toEqual(['off', 'stopped']);
  });

  it('свой домен: cookie попытки __Host- и Secure', async () => {
    const s = await serve({ origin: DOMAIN });

    const sent = await s.ask('/_enter', { method: 'POST', from: DOMAIN });

    expect(sent.headers.get('set-cookie')).toStartWith('__Host-pass_try=');
    expect(sent.headers.get('set-cookie')).toEndWith('; Secure');
    const location = new URL(sent.headers.get('location') ?? '');
    expect(location.origin).toBe('https://oauth.telegram.org');
    expect(location.searchParams.get('redirect_uri')).toBe(
      `${DOMAIN}/_enter/back`,
    );
  });
});

describe('адреса входа', () => {
  it('GET /_enter — 404, HEAD /_enter/back — 405, код не сожжён', async () => {
    const stand = await standUp();
    const s = await serve({ telegram: stand.origin });
    const { cookie, back } = await toTelegram(s, stand);

    expect((await s.ask('/_enter')).status).toBe(404);
    expect(
      (await s.ask(back, { method: 'HEAD', cookies: cookie })).status,
    ).toBe(405);
    expect(
      (await s.ask(back, { method: 'POST', cookies: cookie })).status,
    ).toBe(405);
    expect(stand.tokenCalls).toBe(0);
  });

  it('POST /_enter с чужим Origin и без него — 403, cookie нет', async () => {
    const s = await serve();

    for (const from of ['https://evil.example', 'null', null]) {
      const sent = await s.ask('/_enter', { method: 'POST', from });

      expect(sent.status).toBe(403);
      expect(sent.headers.get('set-cookie')).toBeNull();
    }
  });

  it('страница исхода открывается, form-action пускает на Telegram', async () => {
    const stand = await standUp();
    const s = await serve({ telegram: stand.origin });

    const out = await s.ask('/_enter/out?why=denied');
    const page = await s.ask('/');

    expect(await out.text()).toContain('Ты не вошёл');
    for (const response of [out, page]) {
      expect(response.headers.get('content-security-policy')).toContain(
        `form-action 'self' ${stand.origin}; `,
      );
    }
    expect((await s.ask((await built).sheet)).status).toBe(200);
  });

  it('без поля telegram в политике настоящий Telegram', async () => {
    const s = await serve();

    expect((await s.ask('/')).headers.get('content-security-policy')).toContain(
      "form-action 'self' https://oauth.telegram.org; ",
    );
  });

  it('без signIn адресов входа нет', async () => {
    const s = await serve({ signIn: false });

    expect((await s.ask('/_enter', { method: 'POST' })).status).toBe(405);
    expect((await s.ask('/_enter')).status).toBe(404);
    expect((await s.ask('/_enter/back?code=c&state=s')).status).toBe(404);
    expect((await s.ask('/_enter/out')).status).toBe(404);
    expect((await s.ask('/')).headers.get('content-security-policy')).toContain(
      "form-action 'self'; ",
    );
  });

  it('подставной telegram вместе со своим доменом — бросок при старте', async () => {
    const stand = await standUp();

    await expect(
      serve({ telegram: stand.origin, origin: DOMAIN }),
    ).rejects.toThrow(
      'signIn.telegram: подставной Telegram не для своего домена',
    );
  });

  it('чужой telegram — бросок при старте, порт свободен', async () => {
    const listen = (port: number) =>
      Bun.serve({
        hostname: '127.0.0.1',
        port,
        fetch: () => new Response(''),
      });
    const probe = listen(0);
    const port = Number(probe.port);
    await probe.stop(true);

    await expect(
      serve({ telegram: 'https://evil.example', port }),
    ).rejects.toThrow('signIn.telegram');

    await listen(port).stop(true);
  });
});

describe('/_enter/back — Referrer-Policy', () => {
  const policyOf = (response: Response) =>
    response.headers.get('referrer-policy');

  it('успех, отказ и 405 — no-referrer; «не вышло» и страница — same-origin', async () => {
    const stand = await standUp();
    const s = await serve({ telegram: stand.origin });
    const { cookie, back } = await toTelegram(s, stand);

    const done = await s.ask(back, { cookies: cookie });
    const refused = await s.ask('/_enter/back?code=c&state=s');
    const wrong = await s.ask(back, { method: 'HEAD' });
    const out = await s.ask(refused.headers.get('location') ?? '');
    const page = await s.ask('/');

    expect([done.status, refused.status, wrong.status]).toEqual([
      303, 303, 405,
    ]);
    expect([done, refused, wrong].map(policyOf)).toEqual([
      'no-referrer',
      'no-referrer',
      'no-referrer',
    ]);
    expect([out, page].map(policyOf)).toEqual(['same-origin', 'same-origin']);
  });

  it('сбой возврата — 303 на «не вышло» без кода в адресе, error без текста броска', async () => {
    const s = await serve();
    s.logger.warn = () => {
      throw new Error('страж-возврата');
    };

    const sent = await s.ask('/_enter/back?code=c&state=s');

    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe('/_enter/out?why=ours');
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(policyOf(sent)).toBe('no-referrer');
    expect(s.logger.records.filter((r) => r.level === 'error')).toHaveLength(1);
    expect(JSON.stringify(s.logger.records)).not.toContain('страж');
  });
});
