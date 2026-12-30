import { afterEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { InProcEventBus } from 'dmg-core/app';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { PageBrowserSocket, PageSocketEnd } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { pageAssets } from './page-assets';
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

/** Сервер над учебным приложением; `issue` — что выдать вкладке без пропуска. */
const serve = async (
  issue: () => string | undefined = () => 'pass-1',
  off: (origin: () => string) => void | Promise<void> = () => {},
) => {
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
      person: async (token) => (token === 'pass-1' ? person?.uuid : undefined),
      issue: async () => issue(),
    },
    assets: await built,
    title: 'Задачи <&>',
    port: 0,
    off: () => off(() => origin),
  });
  stops.push(() => server.stop());
  origin = server.origins[0] ?? '';
  return { server, origin, logger };
};

const socket = (port: number, headers: Record<string, string>) =>
  PageSocketEnd.connect(
    new PageBrowserSocket(
      new WebSocket(`ws://127.0.0.1:${port}/_socket`, { headers }),
    ),
  );

describe('pageAssets', () => {
  it('входной кусок, куски модулей и стили: детали, листы, компоненты', async () => {
    const { code, chunks, styles } = await built;

    expect(code).toContain('_chunk-');
    expect(chunks.size).toBeGreaterThan(3);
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

describe('servePage', () => {
  it('новая вкладка: страница с политикой, пропуском и клиентом', async () => {
    const { origin } = await serve();

    const page = await fetch(`${origin}/any/place`);
    const html = await page.text();

    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain(
      "default-src 'none'; script-src 'self'; style-src 'self'",
    );
    expect(page.headers.get('set-cookie')).toBe(
      `${COOKIE}=pass-1; HttpOnly; SameSite=Strict; Path=/`,
    );
    expect(html).toContain('<script type="module" src="/_app.js">');
    expect(html).toContain('<title>Задачи &lt;&amp;&gt;</title>');
  });

  it('пропуск не выдан — страница без клиента и без cookie', async () => {
    const { origin } = await serve(() => undefined);

    const page = await fetch(origin);

    expect(page.headers.get('set-cookie')).toBeNull();
    expect(await page.text()).not.toContain('<script');
  });

  it('годный пропуск новый не выдаётся', async () => {
    const { origin } = await serve();

    const page = await fetch(origin, {
      headers: { Cookie: `${COOKIE}=pass-1` },
    });

    expect(page.headers.get('set-cookie')).toBeNull();
    expect(await page.text()).toContain('<script');
  });

  it('отдаёт входной кусок, кусок модуля и стили; чужое служебное — 404', async () => {
    const { origin } = await serve();
    const [chunk = ''] = (await built).chunks.keys();

    for (const path of ['/_app.js', chunk, '/_app.css']) {
      expect((await fetch(`${origin}${path}`)).status).toBe(200);
    }
    expect((await fetch(`${origin}/_nothing`)).status).toBe(404);
    expect((await fetch(origin, { method: 'POST' })).status).toBe(405);
  });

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
