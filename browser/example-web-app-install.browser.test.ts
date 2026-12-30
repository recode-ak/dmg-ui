import { afterEach, describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { InProcEventBus } from 'dmg-core/app';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { EXAMPLE_PEOPLE } from '../packages/example/src/runners/web/common/example-people.const';
import { ExampleWebAppUiAppDef } from '../packages/example/src/runners/web-app/example-web-app.ui-app';
import {
  type PageAssets,
  pageAssets,
} from '../packages/example/src/runners/web-app/server/page-assets';
import { servePage } from '../packages/example/src/runners/web-app/server/page-server';
import { Browser } from './browser';
import { setValue } from './example-web.probes';
import { region, shown, unfoldNew } from './example-web-app.probes';

// Наименьший клиент на `page-server.ts` в настоящем Chrome: пропуск, по
// которому человек остаётся собой, и новый выпуск при открытой странице.

const SECONDS = 30_000;
const WEB_APP = '../packages/example/src/runners/web-app';
const COOKIE = 'example_pass';
const [person] = EXAMPLE_PEOPLE;
const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const OUTDATED = '[data-notice="outdated"]';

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

/**
 * Сервер наименьшего клиента. Пропуска живут дольше сервера: перезапуск их не
 * теряет. Каждому новичку — новый пропуск; `issues` — сколько их выдано.
 */
const serve = async ({ closed = false } = {}) => {
  const passes = new Set<string>();
  let issues = 0;
  const logger = new MemoryLogger();
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [person?.uuid ?? ''] },
    context,
  );
  const assets = await built;
  const start = (served: PageAssets, port: number) =>
    servePage<ExampleUser>({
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
        person: async (token) => (passes.has(token) ? person?.uuid : undefined),
        issue: async () => {
          if (closed) return undefined;
          issues += 1;
          const token = `pass-${issues}`;
          passes.add(token);
          return token;
        },
      },
      assets: served,
      title: 'Задачи',
      port,
      off: () => {},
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
    restart: async (served: PageAssets = assets) => {
      await server.stop();
      server = await start(served, port);
    },
  };
};

const open = async () => {
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.view({ width: 1280, height: 800, theme: 'light' });
  return page;
};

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
