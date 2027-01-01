import { afterEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { InProcEventBus } from 'dmg-core/app';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import {
  ExampleApp,
  type ExampleUser,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import type { PageFramesSpec } from 'dmg-ui/web-ui';
import { PageBrowserSocket, PageClient, PageSocketEnd } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { pageAssets } from './page-assets';
import { type PageInstall, pageInstall } from './page-install';
import { type PageWaitWords, servePage } from './page-server';

const tmp = useTempDir('page-server-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const COOKIE = 'example_pass';
const [person] = EXAMPLE_PEOPLE;

const built = pageAssets({
  entry: resolve(import.meta.dir, '../client/main.ts'),
  sheets: ['../page-kit/page.css', '../client/app.css'].map((path) =>
    resolve(import.meta.dir, path),
  ),
});

/**
 * Сервер над учебным приложением; `issue` — что выдать вкладке без пропуска,
 * `known` — пропуска, которые сервер узнаёт.
 */
const serve = async (
  issue: (
    request: Request,
  ) => string | undefined | Promise<string | undefined> = () => 'pass-1',
  off: (origin: () => string) => void | Promise<void> = () => {},
  known = new Set(['pass-1']),
  install?: PageInstall,
  {
    hold,
    health,
    wait,
    frames,
  }: {
    wait?: PageWaitWords;
    /** Чего ждёт каждый вызов страницы перед исполнением. */
    hold?: () => Promise<void>;
    health?: () => Promise<boolean>;
    frames?: PageFramesSpec;
  } = {},
) => {
  const issued: (string | undefined)[] = [];
  const logger = new MemoryLogger();
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [person?.uuid ?? ''] },
    context,
  );
  let origin = '';
  const dispatch = new ApiAppDispatch(example.api);
  const server = await servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch: {
        dispatch: async (request) => {
          await hold?.();
          return dispatch.dispatch(request);
        },
      },
      context,
    }),
    callers: example.callers,
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger,
    passes: {
      cookie: COOKIE,
      person: async (token) => (known.has(token) ? person?.uuid : undefined),
      issue: async (request) => {
        const token = await issue(request);
        issued.push(token);
        return token;
      },
    },
    assets: await built,
    ...(install === undefined ? {} : { install }),
    ...(health === undefined ? {} : { health }),
    ...(wait === undefined ? {} : { wait }),
    ...(frames === undefined ? {} : { frames }),
    title: 'Задачи <&>',
    port: 0,
    off: () => off(() => origin),
  });
  stops.push(() => server.stop());
  origin = server.origins[0] ?? '';
  /** `POST /_guest`, как его шлёт страница; `from: null` — без `Origin`. */
  const guest = (token?: string, from: string | null = origin) =>
    fetch(`${origin}/_guest`, {
      method: 'POST',
      headers: {
        ...(from === null ? {} : { Origin: from }),
        ...(token === undefined ? {} : { Cookie: `${COOKIE}=${token}` }),
      },
    });
  return { server, origin, logger, issued, guest };
};

const socket = (port: number, headers: Record<string, string>) =>
  PageSocketEnd.connect(
    new PageBrowserSocket(
      new WebSocket(`ws://127.0.0.1:${port}/_socket`, { headers }),
    ),
  );

describe('pageAssets', () => {
  it('вход, куски модулей и стили: детали, листы, компоненты', async () => {
    const { entry, files, styles } = await built;

    expect(String(files.get(entry)?.body)).toContain('_chunk-');
    expect(files.size).toBeGreaterThan(5);
    expect(styles.indexOf('.dmg-go')).toBeGreaterThan(-1);
    expect(styles.indexOf('.app-menu')).toBeGreaterThan(
      styles.indexOf('.dmg-go'),
    );
  });

  it('серверный импорт в клиенте — отказ сборки', async () => {
    const entry = join(tmp().path, 'main.ts');
    await Bun.write(entry, "import fs from 'node:fs';\nconsole.log(fs);\n");

    await expect(pageAssets({ entry, sheets: [] })).rejects.toThrow('node:fs');
  });
});

describe('servePage — страница и файлы', () => {
  it('страница одна всем: политика и клиент, cookie не ставит', async () => {
    const { origin, issued } = await serve();
    const { entry, sheet } = await built;

    const bare = await fetch(`${origin}/any/place`);
    const html = await bare.text();
    const stranger = await fetch(`${origin}/any/place`, {
      headers: { Cookie: `${COOKIE}=alien` },
    });

    expect(bare.status).toBe(200);
    expect(bare.headers.get('content-security-policy')).toContain(
      `default-src 'none'; script-src 'self' ${(await built).theme.hash}; style-src 'self'`,
    );
    expect(bare.headers.get('cache-control')).toBe('no-store');
    expect(bare.headers.get('set-cookie')).toBeNull();
    expect(stranger.headers.get('set-cookie')).toBeNull();
    expect(await stranger.text()).toBe(html);
    expect(html).toContain(`<script type="module" src="${entry}">`);
    expect(html).toContain(`<link rel="stylesheet" href="${sheet}">`);
    expect(html).toContain('<title>Задачи &lt;&amp;&gt;</title>');
    expect(issued).toEqual([]);
  });

  it('тема — до стилей и первой отрисовки: свой скрипт по хешу', async () => {
    const { origin } = await serve();
    const { theme } = await built;

    const sent = await fetch(origin);
    const html = await sent.text();
    const policy = sent.headers.get('content-security-policy');

    expect(html).toContain(
      `<script>${theme.text}</script><link rel="stylesheet"`,
    );
    expect(policy).toContain(`script-src 'self' ${theme.hash};`);
    expect(policy).not.toContain('unsafe-inline');
  });

  it('каждый путь из страницы и сборки — 200 и надолго', async () => {
    const { origin } = await serve();
    const html = await (await fetch(origin)).text();
    const linked = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(
      ([, path = '']) => path,
    );

    expect(linked).toHaveLength(2);
    for (const path of [...linked, ...(await built).files.keys()]) {
      for (const method of ['GET', 'HEAD']) {
        const sent = await fetch(`${origin}${path}`, { method });

        expect(sent.status).toBe(200);
        expect(sent.headers.get('cache-control')).toBe(
          'public, max-age=31536000, immutable',
        );
      }
    }
  });

  it('прежнего выпуска и чужого служебного нет — 404 без срока; POST — 405', async () => {
    const { origin } = await serve();

    for (const path of ['/_app-00000000.js', '/_app.js', '/_nothing']) {
      const sent = await fetch(`${origin}${path}`);

      expect(sent.status).toBe(404);
      expect(sent.headers.get('cache-control')).toBe('no-store');
    }
    expect((await fetch(origin, { method: 'POST' })).status).toBe(405);
  });
});

const installed = async (worker?: boolean) =>
  pageInstall({
    name: 'Задачи',
    icon: resolve(import.meta.dir, 'icon.png'),
    paper: { light: '#f8fbfa', dark: '#0a1410' },
    styles: (await built).styles,
    words: { offline: 'Нет связи', opens: 'Откроется', retry: 'Повторить' },
    ...(worker === undefined ? {} : { worker }),
  });

describe('servePage — установка', () => {
  it('head — перед скриптом темы, политика пускает манифест и worker', async () => {
    const install = await installed();
    const { origin } = await serve(undefined, undefined, undefined, install);
    const { theme } = await built;

    const sent = await fetch(origin);
    const html = await sent.text();

    // Скрипт переключает метатеги установки: они уже разобраны.
    expect(html).toContain(`${install.head}<script>${theme.text}</script>`);
    const policy = sent.headers.get('content-security-policy');
    expect(policy).toContain("manifest-src 'self'");
    expect(policy).toContain("worker-src 'self'");
  });

  it('каждый файл установки отдан своими заголовками, и по HEAD', async () => {
    const install = await installed();
    const { origin } = await serve(undefined, undefined, undefined, install);

    for (const [path, { headers }] of install.files) {
      for (const method of ['GET', 'HEAD']) {
        const sent = await fetch(`${origin}${path}`, { method });

        expect(sent.status).toBe(200);
        for (const [name, value] of Object.entries(headers)) {
          expect(sent.headers.get(name)).toBe(value);
        }
      }
    }
  });

  it.each([true, false])(
    'worker: %p — /_sw.js без кэша и верного типа',
    async (worker) => {
      const { origin } = await serve(
        undefined,
        undefined,
        undefined,
        await installed(worker),
      );

      const sent = await fetch(`${origin}/_sw.js`);

      expect(sent.status).toBe(200);
      expect(sent.headers.get('cache-control')).toBe('no-store');
      expect(sent.headers.get('content-type')).toBe(
        'text/javascript; charset=utf-8',
      );
    },
  );

  it('без install — ни ссылок, ни файлов', async () => {
    const { origin } = await serve();

    expect(await (await fetch(origin)).text()).not.toContain('manifest');
    expect((await fetch(`${origin}/_sw.js`)).status).toBe(404);
  });
});

describe('servePage — пропуск по POST /_guest', () => {
  const COOKIE_LINE = `${COOKIE}=pass-1; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000`;

  it('новичку — 204 и cookie на 90 дней', async () => {
    const s = await serve();

    const sent = await s.guest();

    expect(sent.status).toBe(204);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(sent.headers.get('set-cookie')).toBe(COOKIE_LINE);
  });

  it('с годным — тот же токен на новые 90 дней, новый не выдаётся', async () => {
    const s = await serve();

    const sent = await s.guest('pass-1');

    expect(sent.status).toBe(204);
    expect(sent.headers.get('set-cookie')).toBe(COOKIE_LINE);
    expect(s.issued).toEqual([]);
  });

  it('две вкладки разом с годным — один и тот же пропуск', async () => {
    const s = await serve();

    const sent = await Promise.all([s.guest('pass-1'), s.guest('pass-1')]);

    expect(sent.map((one) => one.headers.get('set-cookie'))).toEqual([
      COOKIE_LINE,
      COOKIE_LINE,
    ]);
    expect(s.issued).toEqual([]);
  });

  it('с неизвестным — новый', async () => {
    const s = await serve();

    const sent = await s.guest('gone');

    expect(sent.status).toBe(204);
    expect(sent.headers.get('set-cookie')).toBe(COOKIE_LINE);
  });

  it('пропуск не выдан — 403 без cookie', async () => {
    const s = await serve(() => undefined);

    const sent = await s.guest();

    expect(sent.status).toBe(403);
    expect(sent.headers.get('set-cookie')).toBeNull();
  });

  it('чужой Origin и без него — 403, пропуск не выдаётся', async () => {
    const s = await serve();

    for (const from of ['http://evil.example', 'null', null]) {
      for (const token of [undefined, 'pass-1']) {
        const sent = await s.guest(token, from);

        expect(sent.status).toBe(403);
        expect(sent.headers.get('set-cookie')).toBeNull();
      }
    }
    expect(s.issued).toEqual([]);
  });

  it('GET /_guest — 404, пропуска не выдаёт', async () => {
    const s = await serve();

    expect((await fetch(`${s.origin}/_guest`)).status).toBe(404);
    expect(s.issued).toEqual([]);
  });

  it('удалённый пропуск: открытый сокет отвечает, новый — 4403', async () => {
    const known = new Set(['pass-1']);
    const { server, origin } = await serve(undefined, undefined, known);
    const headers = { Origin: origin, Cookie: `${COOKIE}=pass-1` };
    const end = await socket(server.port, headers);
    if (!end.ok) throw new Error('не соединился');
    const client = new PageClient({
      app: ExampleWebAppUiAppDef,
      codes: webAppCodes(ExampleWebAppUiAppDef),
      routes: exampleWebAppRoutes,
      end: end.value,
      observer: new MemoryUiObserver(),
    });

    known.delete('pass-1');
    const answered = await client.call(ListTasksUcDef, {});
    const closed = Promise.withResolvers<number>();
    const again = new WebSocket(`ws://127.0.0.1:${server.port}/_socket`, {
      headers,
    });
    again.onclose = ({ code }) => closed.resolve(code);

    expect(answered).toMatchObject({ kind: 'done' });
    expect(await closed.promise).toBe(4403);
    end.value.close();
  });
});

describe('servePage — соединение и остановка', () => {
  it('сокет: без Origin — 403, со своим и пропуском — hello', async () => {
    const { server, origin } = await serve();
    const Cookie = `${COOKIE}=pass-1`;

    const bare = await fetch(`${origin}/_socket`, { headers: { Cookie } });
    const end = await socket(server.port, { Origin: origin, Cookie });

    expect(bare.status).toBe(403);
    expect(end.ok).toBe(true);
  });

  it('остановка: вход закрыт до отписки реакций, повтор — без действия', async () => {
    const seen: string[] = [];
    const { server } = await serve(undefined, async (origin) => {
      const answered = await fetch(origin()).then(
        () => 'открыт',
        () => 'закрыт',
      );
      seen.push(answered);
    });

    await Promise.all([server.stop(), server.stop()]);

    expect(seen).toEqual(['закрыт']);
  });

  // Порядок — по стороне сервера: клиент читает ответ позже, чем он ушёл.
  it('вызов в пути: сначала он кончился, потом off и обещание; result дошёл', async () => {
    const events: string[] = [];
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const { server, origin } = await serve(
      undefined,
      () => {
        events.push('off');
      },
      undefined,
      undefined,
      {
        hold: async () => {
          started.resolve();
          await release.promise;
          events.push('call');
        },
      },
    );
    const raw = new WebSocket(`ws://127.0.0.1:${server.port}/_socket`, {
      headers: { Origin: origin, Cookie: `${COOKIE}=pass-1` },
    });
    const closed = Promise.withResolvers<number>();
    raw.addEventListener('close', ({ code }) => closed.resolve(code));
    const end = await PageSocketEnd.connect(new PageBrowserSocket(raw));
    if (!end.ok) throw new Error('не соединился');
    const client = new PageClient({
      app: ExampleWebAppUiAppDef,
      codes: webAppCodes(ExampleWebAppUiAppDef),
      routes: exampleWebAppRoutes,
      end: end.value,
      observer: new MemoryUiObserver(),
    });

    const answered = client.call(ListTasksUcDef, {});
    await started.promise;
    const stopped = server.stop().then(() => events.push('stopped'));

    expect(events).toEqual([]);
    release.resolve();
    await stopped;

    expect(events).toEqual(['call', 'off', 'stopped']);
    expect(await answered).toMatchObject({ kind: 'done' });
    expect(await closed.promise).toBe(1001);
  });

  it('гостевой пропуск в пути: off — после него, ответ с cookie дошёл', async () => {
    const events: string[] = [];
    const issuing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<string>();
    const { server, guest } = await serve(
      async () => {
        issuing.resolve();
        const pass = await release.promise;
        events.push('issue');
        return pass;
      },
      () => {
        events.push('off');
      },
    );

    const sent = guest();
    await issuing.promise;
    const stopped = server.stop();

    expect(events).toEqual([]);
    release.resolve('pass-1');
    const response = await sent;
    await stopped;

    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toStartWith(`${COOKIE}=pass-1;`);
    expect(events).toEqual(['issue', 'off']);
  });

  it('браузер оборвал запрос, а пропуск ещё выдаётся — stop() ждёт', async () => {
    const events: string[] = [];
    const issuing = Promise.withResolvers<void>();
    const gone = Promise.withResolvers<void>();
    const release = Promise.withResolvers<string>();
    const { server, origin } = await serve(
      (request) => {
        request.signal.addEventListener('abort', () => gone.resolve());
        issuing.resolve();
        return release.promise;
      },
      () => {
        events.push('off');
      },
    );
    const leaving = new AbortController();
    const sent = fetch(`${origin}/_guest`, {
      method: 'POST',
      headers: { Origin: origin },
      signal: leaving.signal,
    }).catch(() => 'оборван');

    await issuing.promise;
    leaving.abort();
    expect(await sent).toBe('оборван');
    await gone.promise;
    const stopped = server.stop().then(() => events.push('stopped'));
    // Несколько оборотов цикла: серверу сокетов ждать уже некого.
    for (let turn = 0; turn < 20; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(events).toEqual([]);
    release.resolve('pass-1');
    await stopped;
    expect(events).toEqual(['off', 'stopped']);
  });

  it('off бросил — stop() разрешён, одна error без текста броска', async () => {
    const { server, logger } = await serve(undefined, async () => {
      throw new Error('страж-отписки');
    });

    await expect(server.stop()).resolves.toBeUndefined();

    expect(logger.records.filter((r) => r.level === 'error')).toHaveLength(1);
    expect(JSON.stringify(logger.records)).not.toContain('страж');
  });
});

describe('servePage — предел кадров и отказы в журнале', () => {
  it('frames доходят до моста сокетов: сверх запаса — закрытие 4429', async () => {
    const { origin, server } = await serve(
      undefined,
      undefined,
      undefined,
      undefined,
      { frames: { burst: 2, perSecond: 1 } },
    );
    const closed = Promise.withResolvers<number>();
    const raw = new WebSocket(`ws://127.0.0.1:${server.port}/_socket`, {
      headers: { Origin: origin, Cookie: `${COOKIE}=pass-1` },
    });
    raw.onclose = ({ code }) => closed.resolve(code);
    // Только на `hello`: иначе ответы pong гоняли бы пинги по кругу.
    raw.onmessage = () => {
      raw.onmessage = null;
      for (const _ of [1, 2, 3]) raw.send('{"kind":"ping"}');
    };

    expect(await closed.promise).toBe(4429);
  });

  it('негодные frames — бросок при сборке', async () => {
    expect(
      serve(undefined, undefined, undefined, undefined, {
        frames: { burst: 0, perSecond: 1 },
      }),
    ).rejects.toThrow('PageSockets: предел кадров');
  });

  it('frames.guest доходит до моста сокетов', async () => {
    expect(
      serve(undefined, undefined, undefined, undefined, {
        frames: {
          burst: 10,
          perSecond: 1,
          guest: { burst: 0, perSecond: 1 },
        },
      }),
    ).rejects.toThrow('PageSockets: предел кадров гостя');
  });

  it('отказ соединения — один warn на причину, 403 каждый раз', async () => {
    const { origin, logger } = await serve();
    const ask = (headers: Record<string, string>) =>
      fetch(`${origin}/_socket`, { headers });

    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) {
      statuses.push((await ask({ Cookie: `${COOKIE}=pass-1` })).status);
      statuses.push((await ask({ Origin: 'http://spam.example' })).status);
      statuses.push((await ask({ Origin: origin })).status);
    }

    expect(statuses).toEqual(Array(9).fill(403));
    expect(logger.records.map((r) => [r.level, r.meta])).toEqual([
      ['warn', { reason: 'origin' }],
      ['warn', { reason: 'token' }],
    ]);
    expect(JSON.stringify(logger.records)).not.toContain('spam.example');
  });
});

describe('servePage — /health', () => {
  it.each([
    [true, 200],
    [false, 503],
  ])('%p — %i без тела и без кэша, HEAD как GET', async (healthy, code) => {
    const { origin } = await serve(undefined, undefined, undefined, undefined, {
      health: async () => healthy,
    });

    for (const method of ['GET', 'HEAD']) {
      const sent = await fetch(`${origin}/health`, { method });

      expect(sent.status).toBe(code);
      expect(sent.headers.get('cache-control')).toBe('no-store');
      expect(await sent.text()).toBe('');
    }
  });

  it('бросок — 503 и error без текста броска', async () => {
    const { origin, logger } = await serve(
      undefined,
      undefined,
      undefined,
      undefined,
      {
        health: async () => {
          throw new Error('страж-здоровья');
        },
      },
    );

    const sent = await fetch(`${origin}/health`);

    expect(sent.status).toBe(503);
    expect(logger.records.filter((r) => r.level === 'error')).toHaveLength(1);
    expect(JSON.stringify(logger.records)).not.toContain('страж');
  });

  it('висит, а спросивший ушёл — stop() разрешается; поздний отказ пойман', async () => {
    const asked = Promise.withResolvers<void>();
    const check = Promise.withResolvers<boolean>();
    const { server, origin, logger } = await serve(
      undefined,
      undefined,
      undefined,
      undefined,
      {
        health: () => {
          asked.resolve();
          return check.promise;
        },
      },
    );
    const leaving = new AbortController();
    const sent = fetch(`${origin}/health`, { signal: leaving.signal }).catch(
      () => 'оборван',
    );
    await asked.promise;
    leaving.abort();
    expect(await sent).toBe('оборван');

    await server.stop();
    check.reject(new Error('страж-здоровья'));
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(logger.records.filter((r) => r.level === 'error')).toHaveLength(1);
  });

  it('без поля — страница, как любой адрес', async () => {
    const { origin } = await serve();

    const sent = await fetch(`${origin}/health`);

    expect(sent.status).toBe(200);
    expect(sent.headers.get('content-type')).toContain('text/html');
  });
});

describe('servePage: заготовка до клиента', () => {
  const bodyOf = async (wait?: PageWaitWords) => {
    const { origin } = await serve(
      undefined,
      undefined,
      undefined,
      undefined,
      wait === undefined ? {} : { wait },
    );
    const html = await (await fetch(`${origin}/profile`)).text();
    return html.slice(html.indexOf('<body>'), html.indexOf('</body>'));
  };

  it('без слов в теле только скрипт', async () => {
    expect(await bodyOf()).toMatch(
      /^<body><script type="module" src="\/_[^"]+"><\/script>$/,
    );
  });

  it('слова — перед скриптом и экранированы; ссылка ведёт на тот же адрес', async () => {
    const body = await bodyOf({
      loading: 'Грузим <b>',
      slow: 'Долго & ещё',
      retry: '"Снова"',
    });

    expect(body).toStartWith(
      '<body><div class="dmg-wait" role="status"><i></i><i></i><i></i><p>Грузим &lt;b&gt;</p><p class="dmg-slow">Долго &amp; ещё <a class="dmg-alt" href="">&quot;Снова&quot;</a></p></div><script type="module"',
    );
  });
});
