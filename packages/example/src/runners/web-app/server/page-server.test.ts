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
import { PageBrowserSocket, PageClient, PageSocketEnd } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { pageAssets } from './page-assets';
import { type PageInstall, pageInstall } from './page-install';
import { servePage } from './page-server';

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
  issue: () => string | undefined = () => 'pass-1',
  off: (origin: () => string) => void | Promise<void> = () => {},
  known = new Set(['pass-1']),
  install?: PageInstall,
) => {
  const issued: (string | undefined)[] = [];
  const logger = new MemoryLogger();
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [person?.uuid ?? ''] },
    context,
  );
  let origin = '';
  const server = await servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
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
      issue: async () => {
        const token = issue();
        issued.push(token);
        return token;
      },
    },
    assets: await built,
    ...(install === undefined ? {} : { install }),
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
});
