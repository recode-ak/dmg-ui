import { afterEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import type { Trace } from 'dmg-core';
import { InProcEventBus } from 'dmg-core/app';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import {
  ExampleApp,
  type ExampleUser,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { PageBrowserSocket, PageClient, PageSocketEnd } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { ExampleCallers } from '../../web/server/example-callers';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { REPLACED_CLOSE_MS } from '../sign-in/open-sockets';
import { PersonPasses } from '../sign-in/person-passes';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import { startStand } from '../sign-in-stand/telegram-stand';
import {
  rawGet,
  STAND_CLIENT,
} from '../sign-in-stand/telegram-stand.fixture.test';
import { webAppCodes } from '../web-app-codes';
import { pageAssets } from './page-assets';
import { type PageServerSpec, servePage } from './page-server';

// Вход и выход на `servePage`: кто пришёл, продление, выход, закрытие
// соединений и свой домен.

const tmp = useTempDir('page-server-sign-in-');
const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const [anna, boris] = EXAMPLE_PEOPLE;
const ANNA = anna?.uuid ?? '';
const BORIS = boris?.uuid ?? '';
const GUEST = 'guest-1';
const DOMAIN = 'https://school.example';

const built = pageAssets({
  entry: resolve(import.meta.dir, '../client/main.ts'),
  sheets: [resolve(import.meta.dir, '../client/app.css')],
});

type Lookup = (token: string) => Promise<string | undefined>;

const serve = async ({
  cookie = 'example_pass',
  origin: domain,
  signIn = true,
  guests = new Set(['guest-pass']),
  guestPerson,
  port = 0,
  telegram,
  entering = ANNA,
}: {
  cookie?: string;
  origin?: string;
  signIn?: boolean;
  guests?: Set<string>;
  guestPerson?: Lookup;
  port?: number;
  /** Подставной Telegram и кого приложение в нём узнаёт. */
  telegram?: string;
  entering?: string;
} = {}) => {
  const logger = new MemoryLogger();
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [ANNA, BORIS] },
    context,
  );
  /** Сколько действий дошло до исполнения: о вызывающем спрашивают на каждое. */
  const seen = { calls: 0 };
  const open = new ExampleCallers(example.callers);
  const callers = {
    resolve: (uuid: string, trace: Trace) => {
      seen.calls += 1;
      return open.resolve(uuid, trace);
    },
  };
  const clock = { ms: Date.now() };
  const passes = PersonPasses.open(
    join(tmp().path, 'passes.db'),
    () => clock.ms,
  );
  stops.push(() => passes.close());
  const spec: PageServerSpec<ExampleUser> = {
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    // Не человек примера — гость: так же решает раннер, открытый без входа.
    callers,
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger,
    passes: {
      cookie,
      person:
        guestPerson ??
        (async (token) => (guests.has(token) ? GUEST : undefined)),
      issue: async () => {
        guests.add('guest-new');
        return 'guest-new';
      },
    },
    assets: await built,
    ...(signIn
      ? {
          signIn: {
            clientId: '42',
            clientSecret: 'stand-secret',
            person: async () =>
              telegram === undefined
                ? { kind: 'unknown' as const }
                : { kind: 'known' as const, uuid: entering },
            passes,
            words: SIGN_IN_WORDS,
            ...(telegram === undefined ? {} : { telegram }),
          },
        }
      : {}),
    ...(domain === undefined ? {} : { origin: domain }),
    title: 'Задачи',
    port,
    off: () => {},
  };
  const server = await servePage<ExampleUser>(spec);
  stops.push(() => server.stop());
  const origin = `http://127.0.0.1:${server.port}`;
  const ask = (
    path: string,
    {
      method = 'GET',
      pass,
      from = method === 'POST' ? origin : null,
      referer,
    }: {
      method?: string;
      pass?: string;
      from?: string | null;
      referer?: string;
    } = {},
  ) =>
    fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(pass === undefined ? {} : { Cookie: `${cookie}=${pass}` }),
        ...(from === null ? {} : { Origin: from }),
        ...(referer === undefined ? {} : { Referer: referer }),
      },
    });
  const me = async (pass?: string) =>
    (await ask('/_me', pass === undefined ? {} : { pass })).json();
  /** Открытый сокет по пропуску: после `hello` умеет звать действия. */
  const connect = async (pass: string, from = origin) => {
    const raw = new WebSocket(`ws://127.0.0.1:${server.port}/_socket`, {
      headers: { Origin: from, Cookie: `${cookie}=${pass}` },
    });
    const closed = Promise.withResolvers<number>();
    raw.addEventListener('close', ({ code }) => closed.resolve(code));
    const end = await PageSocketEnd.connect(new PageBrowserSocket(raw));
    if (!end.ok) throw new Error('не соединился');
    stops.push(() => end.value.close());
    const client = new PageClient({
      app: ExampleWebAppUiAppDef,
      codes: webAppCodes(ExampleWebAppUiAppDef),
      routes: (await import('../example-web-app.routes')).exampleWebAppRoutes,
      end: end.value,
      observer: new MemoryUiObserver(),
    });
    return { raw, client, closed: closed.promise };
  };
  return {
    server,
    origin,
    ask,
    me,
    connect,
    logger,
    passes,
    clock,
    guests,
    seen,
  };
};

/** Жив ли сокет: ещё открыт после того, как всё посланное дошло. */
const alive = async (end: { client: PageClient; raw: WebSocket }) => {
  await end.client.call(ListTasksUcDef, {});
  return end.raw.readyState === WebSocket.OPEN;
};

const cleared = (cookie: string, secure = '') =>
  `${cookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;

describe('GET /_me', () => {
  it('cookie соседа с байтом A0 перед именем — не наша', async () => {
    const s = await serve();
    const own = s.passes.issue(ANNA);
    const alien = s.passes.issue(BORIS);
    const me = async (cookie: string) =>
      JSON.parse(await rawGet(s.server.port, '/_me', cookie));

    expect(await me(`\u00a0example_pass=${alien}`)).toEqual({ who: 'none' });
    expect(
      await me(`example_pass=${own}; \u00a0example_pass=${alien}`),
    ).toEqual({ who: 'user', uuid: ANNA });
  });

  it('без пропуска, с чужим — none; гостевой и вошедший — свои', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);

    expect(await s.me()).toEqual({ who: 'none' });
    expect(await s.me('alien')).toEqual({ who: 'none' });
    expect(await s.me('guest-pass')).toEqual({ who: 'guest', uuid: GUEST });
    expect(await s.me(pass)).toEqual({ who: 'user', uuid: ANNA });
    const answered = await s.ask('/_me', { pass });
    expect(answered.headers.get('cache-control')).toBe('no-store');
    expect(answered.headers.get('set-cookie')).toBeNull();
  });

  it('просроченный и удалённый — none', async () => {
    const s = await serve();
    const removed = s.passes.issue(ANNA);
    const expired = s.passes.issue(ANNA);
    s.passes.remove(removed);
    s.clock.ms += 91 * 24 * 60 * 60 * 1000;

    expect(await s.me(removed)).toEqual({ who: 'none' });
    expect(await s.me(expired)).toEqual({ who: 'none' });
  });

  it('хранилище бросило — 500, а не «никто»: клиент не возьмёт гостевой поверх', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    s.passes.close();

    const answered = await s.ask('/_me', { pass });

    expect(answered.status).toBe(500);
    expect(JSON.stringify(s.logger.records)).not.toContain(pass);
  });

  it('файл занят — ошибка, а не «гость» и не «никто»; освободился — тот же человек', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const holder = Bun.spawn(
      [
        process.execPath,
        '-e',
        `const { Database } = require('bun:sqlite');
         const db = new Database(${JSON.stringify(join(tmp().path, 'passes.db'))});
         db.run('BEGIN EXCLUSIVE');
         console.log('locked');
         await Bun.sleep(10_000);`,
      ],
      { stdin: 'ignore', stdout: 'pipe' },
    );
    stops.push(() => holder.kill());
    await holder.stdout.getReader().read();

    expect((await s.ask('/_me', { pass })).status).toBe(500);
    const kept = await s.ask('/_guest', { method: 'POST', pass });
    expect(kept.status).toBe(500);
    expect(kept.headers.get('set-cookie')).toBeNull();
    await expect(s.connect(pass)).rejects.toThrow('не соединился');

    holder.kill();
    await holder.exited;
    expect(await s.me(pass)).toEqual({ who: 'user', uuid: ANNA });
  });

  it('без signIn адресов входа нет: /_me — 404, /_leave — 405', async () => {
    const s = await serve({ signIn: false });

    expect((await s.ask('/_me')).status).toBe(404);
    expect((await s.ask('/_leave', { method: 'POST' })).status).toBe(405);
  });
});

describe('POST /_guest вошедшему', () => {
  it('та же cookie на 90 дней, запись на сервере продлена', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    s.clock.ms += 30 * 24 * 60 * 60 * 1000;

    const sent = await s.ask('/_guest', { method: 'POST', pass });
    s.clock.ms += 89 * 24 * 60 * 60 * 1000;

    expect(sent.status).toBe(204);
    expect(sent.headers.get('set-cookie')).toBe(
      `example_pass=${pass}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000`,
    );
    expect(s.passes.person(pass)).toBe(ANNA);
  });

  it('после выхода прежний пропуск не оживает', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    await s.ask('/_leave', { method: 'POST', pass });

    const sent = await s.ask('/_guest', { method: 'POST', pass });

    expect(sent.headers.get('set-cookie')).toStartWith(
      'example_pass=guest-new;',
    );
    expect(s.passes.person(pass)).toBeUndefined();
    expect(await s.me(pass)).toEqual({ who: 'none' });
  });
});

describe('POST /_leave', () => {
  it('пропуск удалён, cookie стёрта, 303 на место, откуда вышел', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const elsewhere = s.passes.issue(ANNA);
    const place = `${s.origin}/announcements?page=1`;

    const sent = await s.ask('/_leave', {
      method: 'POST',
      pass,
      referer: place,
    });

    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(place);
    expect(sent.headers.get('set-cookie')).toBe(cleared('example_pass'));
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(s.passes.person(pass)).toBeUndefined();
    // Другое устройство само не выходит: у него свой пропуск.
    expect(s.passes.person(elsewhere)).toBe(ANNA);
  });

  it('чужое место и без Referer — корень того источника, откуда пришли', async () => {
    const s = await serve();
    const local = `http://localhost:${s.server.port}`;

    const sent = await s.ask('/_leave', {
      method: 'POST',
      from: local,
      referer: 'https://evil.example/x',
    });

    expect(sent.headers.get('location')).toBe(`${local}/`);
  });

  it('сокеты пропуска закрыты, сокет другого человека жив', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const mine = await s.connect(pass);
    const second = await s.connect(pass);
    const other = await s.connect(s.passes.issue(BORIS));

    await s.ask('/_leave', { method: 'POST', pass });

    expect(await mine.closed).toBe(1000);
    expect(await second.closed).toBe(1000);
    expect(await alive(other)).toBe(true);
  });

  it('сообщение, ушедшее от клиента до выхода и ещё не прочитанное, не исполнено', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const mine = await s.connect(pass);
    await mine.client.call(ListTasksUcDef, {});
    const before = s.seen.calls;
    const remove = s.passes.remove.bind(s.passes);
    let late: Promise<unknown> | undefined;
    // Посреди выхода: кадр уже в проводе, сокет сервер ещё не закрыл.
    s.passes.remove = (token) => {
      late = mine.client.call(ListTasksUcDef, {});
      remove(token);
    };

    await s.ask('/_leave', { method: 'POST', pass });
    await mine.closed;

    expect(await late).not.toMatchObject({ kind: 'done' });
    expect(s.seen.calls).toBe(before);
  });

  it('чужой Origin и без него — 403, пропуск и сокет живы', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const end = await s.connect(pass);

    for (const from of ['https://evil.example', 'null', null]) {
      const sent = await s.ask('/_leave', { method: 'POST', pass, from });

      expect(sent.status).toBe(403);
      expect(sent.headers.get('set-cookie')).toBeNull();
    }
    expect(s.passes.person(pass)).toBe(ANNA);
    expect(await alive(end)).toBe(true);
  });

  it('хранилище бросило — 500, cookie цела, сокет жив, пропуска в логе нет', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);
    const end = await s.connect(pass);
    s.passes.remove = () => {
      throw new Error(`диск полон: ${pass}`);
    };

    const sent = await s.ask('/_leave', { method: 'POST', pass });

    expect(sent.status).toBe(500);
    expect(sent.headers.get('set-cookie')).toBeNull();
    expect(await alive(end)).toBe(true);
    expect(JSON.stringify(s.logger.records)).not.toContain(pass);
  });

  it('две cookie пропуска — оба удалены, соединения обоих закрыты', async () => {
    const s = await serve();
    const first = s.passes.issue(ANNA);
    const second = s.passes.issue(BORIS);
    const mine = await s.connect(first);
    const theirs = await s.connect(second);

    const sent = await fetch(`${s.origin}/_leave`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Origin: s.origin,
        Cookie: `example_pass=${first}; example_pass=${second}`,
      },
    });

    expect(sent.status).toBe(303);
    expect(sent.headers.get('set-cookie')).toBe(cleared('example_pass'));
    expect(s.passes.person(first)).toBeUndefined();
    expect(s.passes.person(second)).toBeUndefined();
    expect(await mine.closed).toBe(1000);
    expect(await theirs.closed).toBe(1000);
  });

  it('GET /_leave не выводит', async () => {
    const s = await serve();
    const pass = s.passes.issue(ANNA);

    expect((await s.ask('/_leave', { pass })).status).toBe(404);
    expect(s.passes.person(pass)).toBe(ANNA);
  });

  it('сокет, чей connect ещё идёт, тоже закрыт', async () => {
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<string | undefined>();
    // Порт гостя спрашивают вторым: пока он думает, `connect` висит.
    const s = await serve({
      guestPerson: async () => {
        asked.resolve();
        return answer.promise;
      },
    });
    const raw = new WebSocket(`ws://127.0.0.1:${s.server.port}/_socket`, {
      headers: { Origin: s.origin, Cookie: 'example_pass=slow' },
    });
    const closed = Promise.withResolvers<number>();
    raw.onclose = ({ code }) => closed.resolve(code);
    await asked.promise;

    await s.ask('/_leave', { method: 'POST', pass: 'slow' });

    expect(await closed.promise).toBe(1000);
    answer.resolve(GUEST);
  });
});

describe('recheck()', () => {
  it('после forgetPerson закрыты сокеты забытого, прочие живы', async () => {
    const s = await serve();
    const forgotten = await s.connect(s.passes.issue(ANNA));
    const guest = await s.connect('guest-pass');
    const other = await s.connect(s.passes.issue(BORIS));

    s.passes.forgetPerson(ANNA);
    await s.server.recheck();
    await forgotten.closed;

    expect(await alive(other)).toBe(true);
    expect(await alive(guest)).toBe(true);
  });

  it('гость, которого приложение забыло, закрыт и без signIn', async () => {
    const s = await serve({ signIn: false });
    const guest = await s.connect('guest-pass');

    s.guests.delete('guest-pass');
    await s.server.recheck();

    expect(await guest.closed).toBe(1000);
  });

  it('порт бросил — сокет закрыт, recheck не отклоняется, пропуска в логе нет', async () => {
    let broken = false;
    const s = await serve({
      guestPerson: async (token) => {
        if (broken) throw new Error(`нет связи: ${token}`);
        return GUEST;
      },
    });
    const guest = await s.connect('guest-pass');

    broken = true;
    await s.server.recheck();

    expect(await guest.closed).toBe(1000);
    expect(JSON.stringify(s.logger.records)).not.toContain('guest-pass');
  });
});

describe('origin — свой домен', () => {
  it('HTTPS: cookie с Secure, источник принят, сокет — wss в политике', async () => {
    const s = await serve({ origin: DOMAIN, cookie: '__Host-pass' });
    const pass = s.passes.issue(ANNA);

    const kept = await s.ask('/_guest', { method: 'POST', pass, from: DOMAIN });
    const page = await s.ask('/');
    const end = await s.connect(pass, DOMAIN);

    expect(kept.headers.get('set-cookie')).toBe(
      `__Host-pass=${pass}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000; Secure`,
    );
    expect(page.headers.get('content-security-policy')).toContain(
      'wss://school.example',
    );
    expect(await alive(end)).toBe(true);
    expect(s.server.origins[0]).toBe(DOMAIN);

    const left = await s.ask('/_leave', { method: 'POST', pass, from: DOMAIN });
    expect(left.headers.get('set-cookie')).toBe(
      cleared('__Host-pass', '; Secure'),
    );
    expect(left.headers.get('location')).toBe(`${DOMAIN}/`);
  });

  it('HTTPS и имя без __Host- — бросок при старте', async () => {
    await expect(serve({ origin: DOMAIN })).rejects.toThrow('__Host-');
  });

  it('не источник — бросок при старте', async () => {
    await expect(
      serve({ origin: `${DOMAIN}/`, cookie: '__Host-pass' }),
    ).rejects.toThrow('PageGate');
  });

  it('отказ старта не оставляет занятого порта', async () => {
    const listen = (port: number) =>
      Bun.serve({
        hostname: '127.0.0.1',
        port,
        fetch: () => new Response(''),
      });
    const probe = listen(0);
    const port = Number(probe.port);
    await probe.stop(true);

    for (const refused of [
      { origin: DOMAIN },
      { origin: `${DOMAIN}/`, cookie: '__Host-pass' },
    ]) {
      await expect(serve({ ...refused, port })).rejects.toThrow();
    }

    await listen(port).stop(true);
  });

  it('без signIn и origin заголовки, cookie и политика прежние', async () => {
    const plain = await serve({ signIn: false });
    const signed = await serve();

    const page = await plain.ask('/');
    const kept = await plain.ask('/_guest', {
      method: 'POST',
      pass: 'guest-pass',
    });

    const sockets = `ws://127.0.0.1:${plain.server.port} ws://localhost:${plain.server.port}`;
    expect(page.headers.get('content-security-policy')).toBe(
      `default-src 'none'; script-src 'self' ${(await built).theme.hash}; style-src 'self'; img-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self' ${sockets}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    );
    expect(kept.headers.get('set-cookie')).toBe(
      'example_pass=guest-pass; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000',
    );
    expect(plain.server.origins).toEqual([
      `http://127.0.0.1:${plain.server.port}`,
      `http://localhost:${plain.server.port}`,
    ]);
    expect(await (await signed.ask('/')).text()).toBe(await page.text());
  });
});

describe('вход поверх живого входа', () => {
  it('прежний пропуск снят сразу, его сокет закрыт не раньше срока', async () => {
    const stand = await startStand(STAND_CLIENT);
    stops.push(() => stand.stop());
    const s = await serve({ telegram: stand.origin, entering: BORIS });
    stand.redirect = `${s.origin}/_enter/back`;
    const old = s.passes.issue(ANNA);
    const tab = await s.connect(old);
    const gone = await s.ask('/_enter', { method: 'POST', pass: old });
    const attempt = (gone.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const page = await (await fetch(gone.headers.get('location') ?? '')).text();
    const yes = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';

    const started = performance.now();
    const back = await fetch(yes.replaceAll('&amp;', '&'), {
      redirect: 'manual',
      headers: { Cookie: attempt },
    });
    const pass = /example_pass=([^;]+)/.exec(
      back.headers.getSetCookie().join('\n'),
    )?.[1];

    // Пропуск уже не действует, а соединение ещё живо: `303` в пути.
    expect(await s.me(old)).toEqual({ who: 'none' });
    expect(await s.me(pass)).toEqual({ who: 'user', uuid: BORIS });
    expect(tab.raw.readyState).toBe(WebSocket.OPEN);

    expect(await tab.closed).toBe(1000);
    // Таймер вправе сработать на миллисекунду раньше.
    expect(performance.now() - started).toBeGreaterThanOrEqual(
      REPLACED_CLOSE_MS - 10,
    );
  }, 10_000);
});
