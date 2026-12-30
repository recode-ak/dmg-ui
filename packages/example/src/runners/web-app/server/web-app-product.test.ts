import { afterEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { CoreErrors } from 'dmg-core';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { CreateTaskUcDef, ListTasksUcDef } from 'dmg-core/testing/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { PageBrowserSocket, PageClient, PageSocketEnd } from 'dmg-ui/web-ui';
import { WEB_PATHS } from '../../web/common/web.const';
import { WebServer } from '../../web/server/web-server';
import { APP_BRAND } from '../app-brand.const';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { webAppFonts } from './web-app-fonts';
import { WEB_APP_PRODUCT } from './web-app-product';

const tmp = useTempDir('web-app-product-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Вкладка гостя на поднятом сервере web-приложения. */
const guestTab = async () => {
  const logger = new MemoryLogger();
  const server = await WebServer.start({
    port: 0,
    dataDir: tmp().path,
    delayMs: 0,
    logger,
    product: WEB_APP_PRODUCT,
  });
  stops.push(() => server.stop());
  const origin = server.origins[0] ?? '';
  const issued = await fetch(`${origin}${WEB_PATHS.guest}`, {
    method: 'POST',
    headers: { Origin: origin },
  });
  const [cookie = ''] = (issued.headers.getSetCookie()[0] ?? '').split(';');
  const end = await PageSocketEnd.connect(
    new PageBrowserSocket(
      new WebSocket(`ws://127.0.0.1:${server.port}${WEB_PATHS.socket}`, {
        headers: { Origin: origin, Cookie: cookie },
      }),
    ),
  );
  if (!end.ok) throw new Error('гость не соединился');
  const client = new PageClient({
    app: ExampleWebAppUiAppDef,
    codes: webAppCodes(ExampleWebAppUiAppDef),
    routes: exampleWebAppRoutes,
    end: end.value,
    observer: new MemoryUiObserver(),
  });
  return { client, cookie, logger, end: end.value };
};

describe('WEB_APP_PRODUCT — сборка web-приложения', () => {
  it('вкладка открывается с названием приложения', async () => {
    const server = await WebServer.start({
      port: 0,
      dataDir: tmp().path,
      delayMs: 0,
      logger: new MemoryLogger(),
      product: WEB_APP_PRODUCT,
    });
    stops.push(() => server.stop());

    const html = await (await fetch(server.origins[0] ?? '')).text();

    expect(html).toContain(`<title>${APP_BRAND.name}</title>`);
  });

  // Индекс `dmg-ui/web-ui` реэкспортирует поставщика графа, а тот берёт версию
  // из `package.json`: отбросить манифест может только сборщик.
  it('манифест пакета в куски клиента не попадает', async () => {
    const mark = 'recode-ak/dmg-ui';
    const manifest = resolve(import.meta.dir, '../../../../../../package.json');
    const { code, chunks = [] } = await WEB_APP_PRODUCT.assets();

    expect(await Bun.file(manifest).text()).toContain(mark);
    expect(
      [code, ...chunks.map((chunk) => chunk.code)].join('\n'),
    ).not.toContain(mark);
  });

  it('раздел — свой кусок, «через раз» только кусок missing', async () => {
    const assets = await WEB_APP_PRODUCT.assets();
    const chunks = assets.chunks ?? [];

    expect(assets.entry).toMatch(/^\/_app-[0-9a-z]+\.js$/);
    expect(assets.sheet).toMatch(/^\/_app-[0-9a-f]{8}\.css$/);
    expect(chunks.map(({ path }) => `/${path}`)).not.toContain(assets.entry);

    expect(chunks.length).toBeGreaterThan(5);
    expect(assets.code).toContain('_c-');
    expect(chunks.filter((chunk) => chunk.flaky)).toHaveLength(1);
    expect(chunks.find((chunk) => chunk.flaky)?.code).toContain(
      'Код раздела приехал.',
    );
  });
});

describe('WEB_APP_PRODUCT — коды экранов', () => {
  it('реестр кода — один кусок, кусков с кодом одного экрана нет', async () => {
    const { chunks = [] } = await WEB_APP_PRODUCT.assets();
    const entries = chunks.flatMap((chunk) => chunk.entryPoint ?? []);

    expect(
      entries.filter((entry) =>
        /\.[spn]code\.ts$|task-list-page\.ts$/.test(entry),
      ),
    ).toEqual([]);
    expect(
      entries.filter((entry) => entry.endsWith('web-app/web-app-codes.ts')),
    ).toHaveLength(1);
  });
});

describe('WEB_APP_PRODUCT — слова уведомлений', () => {
  it('в куске слов и в том, что он тянет сверх входного, нет кода раздела', async () => {
    const { code, entry = '', chunks = [] } = await WEB_APP_PRODUCT.assets();
    // Общий код сборка держит во входе, и куски берут его оттуда.
    const own = entry.slice(1);
    const byPath = new Map(
      [{ path: own, code }, ...chunks].map((chunk) => [chunk.path, chunk]),
    );
    // Только статические импорты: `import()` кусок с собой не тянет.
    const pulled = (text: string, seen = new Set<string>()): Set<string> => {
      for (const [, path = ''] of text.matchAll(
        /(?:from|import)\s*"\.\/([^"]+\.js)"/g,
      )) {
        const chunk = byPath.get(path);
        if (chunk === undefined || seen.has(path)) continue;
        seen.add(path);
        pulled(String(chunk.code), seen);
      }
      return seen;
    };
    const words = chunks.find((chunk) =>
      chunk.entryPoint?.endsWith('web-app/web-app-notes.ts'),
    );
    const loaded = new Set([own, ...pulled(String(code))]);
    const extra = [...pulled(String(words?.code))].filter(
      (path) => !loaded.has(path),
    );
    const texts = [words?.code, ...extra.map((path) => byPath.get(path)?.code)];

    expect(words).toBeDefined();
    // Разбор импортов что-то находит: куску слов нужен хотя бы вход.
    expect([...pulled(String(words?.code))]).toContain(own);
    // `app-deal` — разметка вида задач.
    expect(texts.filter((text) => String(text).includes('app-deal'))).toEqual(
      [],
    );
  });
});

describe('WEB_APP_PRODUCT — вид страницы', () => {
  it('стили: детали пакета, затем расстановка и тема примера', async () => {
    const { styles } = await WEB_APP_PRODUCT.assets();
    const parts = styles.indexOf('.dmg-go');
    const shell = styles.indexOf('.app-menu');

    expect(parts).toBeGreaterThan(-1);
    expect(shell).toBeGreaterThan(parts);
  });

  it('заготовка до скрипта: знак, имя, очертания и «Повторить» без скрипта', () => {
    const { head, body } = WEB_APP_PRODUCT.page ?? { head: '', body: '' };

    expect(head).toBe('<meta name="color-scheme" content="light dark">');
    expect(body).toMatch(/<svg[^>]*aria-hidden="true"/);
    // Имя в `span`: при крупном тексте обрезается оно, а не ложится на соседа.
    expect(body).toContain('<span>Задачник</span>');
    expect(body).toContain('class="dmg-wait"');
    expect(body).toContain('<a class="dmg-alt" href="">Повторить</a>');
    expect(body).not.toMatch(/<script|style=/);
  });
});

describe('WEB_APP_PRODUCT — установка', () => {
  it('страница называет манифест, сервер отдаёт файлы и worker', async () => {
    const server = await WebServer.start({
      port: 0,
      dataDir: tmp().path,
      delayMs: 0,
      logger: new MemoryLogger(),
      product: WEB_APP_PRODUCT,
    });
    stops.push(() => server.stop());
    const origin = server.origins[0] ?? '';
    const { head = '', files = new Map() } = await WEB_APP_PRODUCT.assets();

    const page = await fetch(origin);
    expect(head).toContain('<link rel="manifest" href="/_app.webmanifest">');
    expect(await page.text()).toContain(head);
    expect(page.headers.get('content-security-policy')).toContain(
      "worker-src 'self'",
    );
    expect([...files.keys()].sort()).toEqual(
      expect.arrayContaining(['/_app.webmanifest', '/_sw.js']),
    );
    for (const [path, { headers }] of files) {
      const sent = await fetch(`${origin}${path}`);

      expect(sent.status).toBe(200);
      expect(sent.headers.get('cache-control')).toBe(headers['Cache-Control']);
      expect(sent.headers.get('content-type')).toBe(headers['Content-Type']);
    }
    const manifest = await (await fetch(`${origin}/_app.webmanifest`)).json();
    expect(manifest).toMatchObject({ name: 'Задачник' });
  });
});

const FONTS = resolve(import.meta.dir, '../client/fonts');
const FACES = ['latin', 'cyrillic', 'cyrillic-ext'].map(
  (subset) => `onest-${subset}-wght-normal.woff2`,
);

describe('WEB_APP_PRODUCT — шрифт Onest', () => {
  it('три начертания своими адресами, с диапазонами и swap', async () => {
    const { styles } = await WEB_APP_PRODUCT.assets();
    const faces = styles.match(/@font-face\s*{[^}]*}/g) ?? [];

    expect(faces).toHaveLength(3);
    for (const [at, face] of faces.entries()) {
      expect(face).toMatch(
        new RegExp(`url\\("/_fonts/[0-9a-f]{8}-${FACES[at]}"\\)`),
      );
      expect(face).toContain('font-display: swap');
      expect(face).toMatch(/unicode-range:\s+U\+/);
    }
    expect(styles).toContain('--dmg-font: "Onest", system-ui, sans-serif;');
  });

  it('сервер отдаёт файлы байт в байт', async () => {
    const server = await WebServer.start({
      port: 0,
      dataDir: tmp().path,
      delayMs: 0,
      logger: new MemoryLogger(),
      product: WEB_APP_PRODUCT,
    });
    stops.push(() => server.stop());

    const { fonts = [] } = await WEB_APP_PRODUCT.assets();
    expect(fonts).toHaveLength(FACES.length);
    for (const [at, name] of FACES.entries()) {
      const sent = await fetch(`${server.origins[0]}${fonts[at]?.path}`);

      expect(sent.status).toBe(200);
      expect(sent.headers.get('cache-control')).toContain('immutable');
      expect(sent.headers.get('content-type')).toBe('font/woff2');
      expect(sent.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await sent.arrayBuffer())).toEqual(
        await Bun.file(join(FONTS, name)).bytes(),
      );
    }
  });

  it('рядом со шрифтом — текст OFL 1.1', async () => {
    const licence = await Bun.file(join(FONTS, 'OFL.txt')).text();

    expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(licence).toContain('The Onest Project Authors');
  });

  it('файлов нет (в поставке пакета) — сборка без шрифтов, а не отказ', async () => {
    expect(await webAppFonts(tmp().path)).toEqual([]);
  });
});

describe('WEB_APP_PRODUCT — гость по сокету', () => {
  it('открывает «Объявления»; задачи ему ни записать, ни прочитать', async () => {
    const tab = await guestTab();

    await tab.client.route('/announcements');
    const created = await tab.client.call(CreateTaskUcDef, { title: 'Хлеб' });
    const listed = await tab.client.call(ListTasksUcDef, {});

    expect(tab.client.region('main').view?.data).toMatchObject({
      items: expect.arrayContaining(['Объявления можно читать и без входа']),
    });
    const unauthorized = {
      kind: 'refused',
      refusal: { code: CoreErrors.UNAUTHORIZED.code },
    };
    expect(created).toMatchObject(unauthorized);
    expect(listed).toMatchObject(unauthorized);
    const log = JSON.stringify(tab.logger.records);
    const [, uuid = tab.cookie] = tab.cookie.split('.');
    expect(uuid).not.toBe('');
    expect(log).not.toContain(uuid);
    expect(log).not.toContain(tab.cookie.split('=')[1]);
    tab.end.close();
  });
});
