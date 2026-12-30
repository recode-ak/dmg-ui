import { afterEach, describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { serveSmallestStand } from '../packages/example/src/runners/web/server/smallest-stand';
import {
  type PageAssets,
  pageAssets,
} from '../packages/example/src/runners/web-app/server/page-assets';
import { pageInstall } from '../packages/example/src/runners/web-app/server/page-install';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, shown, unfoldNew } from './example-web-app.probes';

// Наименьший клиент на `page-server.ts` в настоящем Chrome: пропуск, по
// которому человек остаётся собой, новый выпуск при открытой странице, «Нет
// связи» от worker и его снятие. Пункт меню «Добавить на главный экран» — на
// учебном приложении: у наименьшего клиента меню человека нет.

const SECONDS = 30_000;
const WEB_APP = '../packages/example/src/runners/web-app';
const COOKIE = 'example_pass';
/** Анна учебного домена. */
const PERSON = '00000000-0000-4000-8000-000000000001';
const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const OUTDATED = '[data-notice="outdated"]';
const LOST = '.app-lost';
/** Worker встал и взял открытую страницу; событие не меняет DOM. */
const CONTROLLED = `new Promise((done) => {
  const { serviceWorker } = navigator;
  serviceWorker.addEventListener('controllerchange', () => done(true));
  if (serviceWorker.controller !== null) done(true);
})`;

const tmp = useTempDir('example-web-app-install-');
const stops: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const SMALLEST = resolve(import.meta.dir, WEB_APP, 'smallest/main.ts');
const build = (entry: string) =>
  pageAssets({
    entry,
    sheets: [resolve(import.meta.dir, WEB_APP, 'page-kit/page.css')],
  });
const built = build(SMALLEST);

/** Следующий выпуск того же клиента: другой код входа — другое его имя. */
const nextRelease = async () => {
  const entry = join(tmp().path, 'main.ts');
  // Копией, а не импортом: импорт ради эффекта сборка выбросила бы целиком.
  const main = await Bun.file(SMALLEST).text();
  const start = JSON.stringify(resolve(SMALLEST, '../start-client'));
  await Bun.write(
    entry,
    `${main.replace("'./start-client'", start)}console.log('второй выпуск');\n`,
  );
  return build(entry);
};

const install = (assets: PageAssets, worker: boolean) =>
  pageInstall({
    name: 'Задачи',
    icon: resolve(import.meta.dir, WEB_APP, 'server/icon.png'),
    paper: { light: '#f8fbfa', dark: '#0a1410' },
    styles: assets.styles,
    words: {
      offline: 'Нет связи',
      opens: 'Откроется, когда она появится',
      retry: 'Повторить',
    },
    worker,
  });

/**
 * Сервер наименьшего клиента. Пропуска живут дольше сервера: перезапуск их не
 * теряет. Каждому новичку — новый пропуск; `issues` — сколько их выдано.
 */
const serve = async ({ closed = false } = {}) => {
  const passes = new Set<string>();
  let issues = 0;
  const logger = new MemoryLogger();
  const dataDir = tmp().path;
  const assets = await built;
  const start = async (served: PageAssets, port: number, worker = true) =>
    serveSmallestStand({
      install: await install(served, worker),
      dataDir,
      person: PERSON,
      passes: {
        cookie: COOKIE,
        person: async (token) => (passes.has(token) ? PERSON : undefined),
        issue: async () => {
          if (closed) return undefined;
          issues += 1;
          const token = `pass-${issues}`;
          passes.add(token);
          return token;
        },
      },
      assets: served,
      port,
      logger,
    });
  let server = await start(assets, 0);
  stops.push(() => server.stop());
  const { port } = server;
  return {
    assets,
    // Пропуск живёт на хосте: весь сценарий идёт по одному имени.
    origin: `http://localhost:${port}`,
    issues: () => issues,
    /** Тот же порт, сборка — новая: прежний сервер закрывает соединения. */
    restart: async (served: PageAssets = assets, worker = true) => {
      await server.stop();
      server = await start(served, port, worker);
    },
    halt: () => server.stop(),
    resume: async () => {
      server = await start(assets, port);
    },
  };
};

const launch = async () => {
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  /** Ещё одна вкладка того же профиля. */
  return async () => {
    const page = await browser.newPage();
    await page.view({ width: 1280, height: 800, theme: 'light' });
    return page;
  };
};

const open = async () => (await launch())();

/** Переход при выключенном сервере: без worker он не удаётся вовсе. */
const visit = (page: BrowserPage, url: string) =>
  page.goto(url).catch(() => {});

/** Отвечает ли worker на сообщение страницы «Нет связи»: надгробие молчит. */
const ANSWERS = `new Promise((done) => {
  const { controller } = navigator.serviceWorker;
  if (controller === null) return done(false);
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => done(true);
  setTimeout(() => done(false), 300);
  controller.postMessage(null, [port2]);
})`;

describe('пропуск по запросу страницы в Chrome', () => {
  test(
    'по ссылке с чужого сайта — тот же человек, адрес с параметрами цел',
    async () => {
      const server = await serve();
      // Параметр из описания экрана: незнакомый клиент из адреса убирает.
      const link = `${server.origin}/?page=1`;
      const other = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () =>
          new Response(`<!doctype html><a href="${link}">Задачи</a>`, {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      });
      stops.push(() => other.stop(true));
      const page = await open();

      await page.goto(server.origin);
      await page.waitFor(shown('main', 'taskList'));
      expect(server.issues()).toBe(1);

      await page.goto(`http://127.0.0.1:${other.port}/`);
      await page.clickToLoad('a');
      await page.waitFor(shown('main', 'taskList'));

      expect(await page.url()).toBe('/?page=1');
      expect(server.issues()).toBe(1);
    },
    SECONDS,
  );

  test(
    'пропуск не выдаётся — слова и «Повторить», а не пустая страница',
    async () => {
      const server = await serve({ closed: true });
      const page = await open();

      await page.goto(server.origin);
      await page.waitFor('button.dmg-go');

      expect(await page.text('body')).toContain('Сейчас недоступно');
    },
    SECONDS,
  );
});

describe('новый выпуск при открытой странице в Chrome', () => {
  test(
    'тот же выпуск после перезапуска молчит; другой — полоса, набранное цело, «Обновить» убирает',
    async () => {
      const server = await serve();
      const page = await open();
      await page.goto(server.origin);
      await page.waitFor(shown('main', 'taskList'));
      await unfoldNew(page);
      await setValue(page, TITLE, 'Набранное');
      // Ответы на проверку выпуска: виден сам запрос, а не только полоса.
      await page.evaluate(`(() => {
        window.asked = [];
        const real = window.fetch.bind(window);
        window.fetch = async (url, init) => {
          const response = await real(url, init);
          if (init?.method === 'HEAD') window.asked.push(response.status);
          return response;
        };
      })()`);

      await server.restart();
      await page.waitUntil('window.asked.length === 1', 15_000);

      expect(await page.evaluate<number[]>('window.asked')).toEqual([200]);
      expect(
        await page.evaluate<boolean>(`!document.querySelector('${OUTDATED}')`),
      ).toBe(true);

      await server.restart(await nextRelease());
      await page.waitFor(OUTDATED, 15_000);

      expect(await page.text(OUTDATED)).toContain('Вышло обновление');
      expect(
        await page.evaluate<string>(`document.querySelector('${TITLE}').value`),
      ).toBe('Набранное');

      await page.waitUntil(
        `!document.querySelector('${OUTDATED} button').disabled`,
      );
      await page.clickToLoad(`${OUTDATED} button`);
      await page.waitFor(shown('main', 'taskList'));
      expect(
        await page.evaluate<boolean>(`!document.querySelector('${OUTDATED}')`),
      ).toBe(true);
    },
    SECONDS,
  );
});

describe('«Нет связи» от worker в Chrome', () => {
  test(
    'сервер выключен — наша страница; вернулся — открывается сама по тому же адресу',
    async () => {
      const server = await serve();
      const tab = await launch();
      const first = await tab();
      await first.goto(server.origin);
      await first.waitFor(shown('main', 'taskList'));
      await first.evaluate(CONTROLLED);

      await server.halt();
      const page = await tab();
      await page.goto(`${server.origin}/?page=1`);
      await page.waitFor(LOST);

      expect(await page.text(LOST)).toContain('Нет связи');
      // Стили встроены и пущены политикой по хешу.
      expect(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector('${LOST}')).display`,
        ),
      ).toBe('grid');
      expect(await page.evaluate<string[]>('caches.keys()')).toEqual([]);

      // Открывает сам скрипт страницы: он тоже пущен по хешу.
      await page.untilLoaded(() => server.resume());
      await page.waitFor(shown('main', 'taskList'), 20_000);
      expect(await page.url()).toBe('/?page=1');
    },
    SECONDS,
  );

  test(
    '`worker: false` снимает его, набранное в открытой вкладке цело',
    async () => {
      const server = await serve();
      const tab = await launch();
      const first = await tab();
      await first.goto(server.origin);
      await first.waitFor(shown('main', 'taskList'));
      await first.evaluate(CONTROLLED);
      await unfoldNew(first);
      await setValue(first, TITLE, 'Набранное');

      await server.restart(undefined, false);
      const second = await tab();
      await second.goto(server.origin);
      await second.waitFor(shown('main', 'taskList'));
      // Ждём замены: прежний worker отвечал на сообщение, надгробие — нет.
      await second.evaluate(`new Promise(async (done, fail) => {
        for (let tries = 0; tries < 30; tries += 1) {
          if (!(await ${ANSWERS})) return done(true);
          await new Promise((next) => setTimeout(next, 200));
        }
        fail(new Error('прежний worker не заменён'));
      })`);

      expect(
        await first.evaluate<string>(
          `document.querySelector('${TITLE}').value`,
        ),
      ).toBe('Набранное');

      await server.halt();
      const page = await tab();
      await visit(page, server.origin);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${LOST}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});

const MAIN = resolve(import.meta.dir, WEB_APP, 'client/main.ts');
const ITEM = '.app-me [data-install]';
const STEPS = '.app-me .app-steps';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** Учебное приложение под Анной; `files` — подмена исходников клиента. */
const learning = async (files?: Readonly<Record<string, string>>) => {
  const fixture = await ExampleWebAppFixture.start(
    tmp().path,
    files === undefined ? {} : { files },
  );
  stops.push(() => fixture.stop());
  const page = await open();
  await fixture.open(page);
  await page.waitFor(shown('main', 'taskList'));
  await page.click('.app-me > summary');
  return page;
};

describe('«Добавить на главный экран» в Chrome', () => {
  test(
    'браузер предложил окно — пункт в меню, окно зовётся один раз',
    async () => {
      const page = await learning();
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${ITEM}') === null`,
        ),
      ).toBe(true);
      // Телефон и событие браузера: настоящее окно без телефона не позвать.
      await page.evaluate(`(() => {
        window.matchMedia = () => ({ matches: true });
        window.prompts = 0;
        const event = new Event('beforeinstallprompt', { cancelable: true });
        event.prompt = async () => { window.prompts += 1; };
        window.dispatchEvent(event);
        window.held = event.defaultPrevented;
      })()`);

      await page.waitFor(ITEM);
      await page.click(ITEM);
      await page.waitUntil(`document.querySelector('${ITEM}') === null`);

      expect(await page.evaluate<boolean>('window.held')).toBe(true);
      expect(await page.evaluate<number>('window.prompts')).toBe(1);
    },
    SECONDS,
  );

  test(
    'iPhone — шаги открываются под пунктом и прячутся',
    async () => {
      const main = await Bun.file(MAIN).text();
      const page = await learning({
        // До клиента: iPhone он узнаёт, пока создаётся.
        [MAIN]: main.replace(
          'void new WebAppClient',
          `Object.defineProperty(navigator, 'standalone', { value: false });
Object.defineProperty(navigator, 'userAgent', { value: '${IPHONE}' });
const media = window.matchMedia.bind(window);
window.matchMedia = (query) =>
  query === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : media(query);
// Настольный Chrome шлёт своё предложение, а на iPhone такого события нет.
window.addEventListener('beforeinstallprompt', (event) =>
  event.stopImmediatePropagation(),
);
void new WebAppClient`,
        ),
      });

      await page.click(ITEM);
      await page.waitFor(STEPS);
      expect(await page.text(STEPS)).toContain('На экран «Домой»');

      await page.click(ITEM);
      await page.waitUntil(`document.querySelector('${STEPS}') === null`);
    },
    SECONDS,
  );
});
