import { afterEach, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { WebServer } from '../packages/example/src/runners/web/server/web-server';
import type { WebServerHandle } from '../packages/example/src/runners/web/server/web-server.types';
import { pageAssets } from '../packages/example/src/runners/web-app/server/page-assets';
import { WEB_APP_PRODUCT } from '../packages/example/src/runners/web-app/server/web-app-product';
import { Browser } from './browser';
import { setValue } from './example-web.probes';
import {
  follow,
  OPEN_TASKS,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Наименьший клиент (`smallest` на `page-kit`) на сервере учебного приложения
// в настоящем Chrome: то, что продукт получает, скопировав папки. Сервер тот
// же, сборка — своя: вход `smallest/main.ts` и один лист раскладки.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-smallest-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const WEB_APP = '../packages/example/src/runners/web-app';

const serve = async () => {
  const { entry, sheet, styles, files } = await pageAssets({
    entry: resolve(import.meta.dir, WEB_APP, 'smallest/main.ts'),
    sheets: [resolve(import.meta.dir, WEB_APP, 'page-kit/page.css')],
  });
  // Сервер учебного приложения отдаёт ту же сборку по тем же путям.
  const assets = {
    code: String(files.get(entry)?.body),
    styles,
    entry,
    sheet,
    chunks: [...files]
      .filter(([path]) => path !== entry && path !== sheet)
      .map(([path, { body }]) => ({
        path: path.slice(1),
        code: String(body),
        flaky: false,
      })),
  };
  const dataDir = tmp().path;
  const start = (port: number): Promise<WebServerHandle> =>
    WebServer.start({
      port,
      dataDir,
      delayMs: 0,
      logger: new MemoryLogger(),
      product: {
        ...WEB_APP_PRODUCT,
        page: { head: '', body: '' },
        assets: async () => assets,
      },
    });
  let server = await start(0);
  stops.push(() => server.stop());
  return {
    origin: `http://127.0.0.1:${server.port}`,
    halt: () => server.stop(),
    resume: async () => {
      server = await start(server.port);
    },
  };
};

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const CREATE = `${region('main')} form[data-form="create"] button[type="submit"]`;
const SIDE_OPEN = `document.querySelector('${region('side')}:not([data-empty])') !== null`;
const OFFLINE = '[data-notice="offline"]';

describe('наименьший клиент в Chrome', () => {
  test(
    'первый экран, меню, действие с ответом, соседняя область, обрыв и возврат',
    async () => {
      const server = await serve();
      const browser = await Browser.launch();
      stops.push(() => browser.close());
      const page = await browser.newPage();
      await page.view({ width: 1280, height: 800, theme: 'light' });

      await page.goto(server.origin);
      // Входа у наименьшего клиента нет: пропуск берётся запросом, как вход
      // продукта, и страница открывается заново.
      await page.evaluate(`fetch('/_enter/anna', { method: 'POST' })`);
      await page.goto(server.origin);
      await page.waitFor(shown('main', 'taskList'));

      await follow(page, '/announcements');
      await page.waitFor(`${region('main')} textarea`);
      await follow(page, '/');
      await page.waitFor(shown('main', 'taskList'));

      await unfoldNew(page);
      await setValue(page, TITLE, 'Первая');
      await page.click(CREATE);
      await page.waitUntil(`${OPEN_TASKS} === 1`);

      await page.click(`${region('main')} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.click(`${region('side')} [data-close]`);
      await page.waitUntil(`!(${SIDE_OPEN})`);

      await server.halt();
      await page.waitFor(OFFLINE);
      await server.resume();
      await page.waitUntil(`document.querySelector('${OFFLINE}') === null`);
      expect(await page.text(region('main'))).toContain('Первая');
    },
    SECONDS,
  );
});
