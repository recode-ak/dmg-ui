import { afterEach, describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { serveSmallestStand } from '../packages/example/src/runners/web/server/smallest-stand';
import {
  type PageAssets,
  pageAssets,
} from '../packages/example/src/runners/web-app/server/page-assets';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import {
  ExampleWebAppFixture,
  type ExampleWebAppSetup,
} from './example-web-app.fixture';
import {
  failure,
  follow,
  openByAddress,
  region,
  shown,
} from './example-web-app.probes';

// Что видит человек, пока страница или её код не приехали: заготовка из HTML
// сервера и «Повторить» после оборванного куска кода — в настоящем Chrome.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-first-words-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const open = async () => {
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  return browser.newPage();
};

const started = async (setup?: ExampleWebAppSetup) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, setup);
  stops.push(() => fixture.stop());
  return { fixture, page: await open() };
};

const EXAMPLE = join(import.meta.dir, '../packages/example/src');

const replaced = async (file: string, from: string, to: string) => {
  const path = join(EXAMPLE, file);
  const source = await Bun.file(path).text();
  if (!source.includes(from)) throw new Error(`${file} написан иначе: ${from}`);
  return [path, source.replace(from, to)] as const;
};

/**
 * Реестр кода, берущий экран своим `import()`: браузер помнит его неудачу до
 * перезагрузки, в отличие от загрузчика-подмены.
 */
const lazy = async (file: string, name: string, from: string) => {
  const [path, source] = await replaced(
    file,
    `new ${name}()`,
    `new (await import('${from}')).${name}()`,
  );
  const statically = `import { ${name} } from '${from}';\n`;
  if (!source.includes(statically)) throw new Error(`${file}: нет импорта`);
  return { [path]: source.replace(statically, '') };
};

const lazyProfile = () =>
  lazy(
    'frontend/profile/logic/profile-codes.ts',
    'ProfileSummaryScreenCode',
    './check-profile/profile-summary.scode',
  );

const lazyUser = () =>
  lazy(
    'frontend/users/logic/users-codes.ts',
    'UserCardScreenCode',
    './view-user/user-card.scode',
  );

const FAILED = (name: 'main' | 'side') =>
  `${region(name)} [data-place="failed"] button`;

const marked = (page: BrowserPage) =>
  page.evaluate('void (window.before = true)');
const kept = (page: BrowserPage) =>
  page.evaluate<boolean>('window.before === true');

describe('web-приложение: код экрана не приехал', () => {
  test(
    'в main: «Повторить» перезагружает страницу, и экран открывается',
    async () => {
      const { fixture, page } = await started({
        files: await lazyProfile(),
        flaky: 'check-profile/profile-summary.scode.ts',
      });
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await follow(page, '/profile');
      await page.waitFor(FAILED('main'));
      await marked(page);

      await page.untilLoaded(() => page.click(FAILED('main')));

      await page.waitFor(shown('main', 'profileSummary'));
      expect(await kept(page)).toBe(false);
    },
    SECONDS,
  );

  test(
    'в side: перезагрузка закрывает панель, повторный переход открывает экран',
    async () => {
      const { fixture, page } = await started({
        files: await lazyUser(),
        flaky: 'view-user/user-card.scode.ts',
      });
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await openByAddress(page, '/user');
      await page.waitFor(FAILED('side'));

      await page.untilLoaded(() => page.click(FAILED('side')));

      await page.waitFor(shown('main', 'taskList'));
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
    },
    SECONDS,
  );

  test(
    'без связи «Повторить» не перезагружает: вместо страницы была бы ошибка браузера',
    async () => {
      const { fixture, page } = await started({
        files: await lazyProfile(),
        flaky: 'check-profile/profile-summary.scode.ts',
      });
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await follow(page, '/profile');
      await page.waitFor(FAILED('main'));
      await marked(page);
      await fixture.halt();
      await page.waitFor(`${FAILED('main')}[aria-disabled="true"]`);

      await page.mouseClick(FAILED('main'));
      await Bun.sleep(500);

      expect(await kept(page)).toBe(true);
      await fixture.resume();
    },
    SECONDS,
  );

  test(
    'отказ вида — слова приложения, а не пакета',
    async () => {
      const [path, source] = await replaced(
        'runners/web-app/client/shell-texts.const.ts',
        "later: 'Попробуй позже'",
        "later: 'Загляни вечером'",
      );
      const { fixture, page } = await started({ files: { [path]: source } });
      await fixture.open(page, '/missing');
      await page.waitFor(failure('main', 'unavailable'));

      expect(await page.text(failure('main', 'unavailable'))).toBe(
        'Сейчас недоступно. Загляни вечером',
      );
    },
    SECONDS,
  );
});

/** Анна учебного домена. */
const PERSON = '00000000-0000-4000-8000-000000000001';

const built = pageAssets({
  entry: resolve(EXAMPLE, 'runners/web-app/smallest/main.ts'),
  sheets: [
    resolve(import.meta.dir, '../packages/web-ui/src/parts/parts.css'),
    resolve(EXAMPLE, 'runners/web-app/page-kit/page.css'),
  ],
});

/** Наименьший клиент на `servePage`: слова заготовки даёт стенд. */
const serve = async ({
  assets,
  known = async () => PERSON,
  issue = true,
}: {
  assets?: (built: PageAssets) => PageAssets;
  /** Что отвечает пропуск при соединении. */
  known?: () => Promise<string | undefined>;
  issue?: boolean;
} = {}) => {
  const server = await serveSmallestStand({
    dataDir: tmp().path,
    person: PERSON,
    passes: {
      cookie: 'example_pass',
      person: known,
      issue: async () => (issue ? 'pass-1' : undefined),
    },
    assets: assets ? assets(await built) : await built,
    logger: new MemoryLogger(),
    port: 0,
  });
  stops.push(() => server.stop());
  return server.origins[0] ?? '';
};

const BOOT = 'body > .dmg-wait';
const RELOAD = `${BOOT} a`;

const seen = (page: BrowserPage, selector: string) =>
  page.evaluate<boolean>(
    `document.querySelector('${selector}').checkVisibility({ visibilityProperty: true })`,
  );

const topOf = (page: BrowserPage, selector: string) =>
  page.evaluate<number>(
    `document.querySelector('${selector}').getBoundingClientRect().top`,
  );

/** Сроки анимаций заготовки перемотаны: ждать их незачем. */
const rewind = (page: BrowserPage, ms: number) =>
  page.evaluate(
    `document.querySelector('${BOOT}').getAnimations({ subtree: true }).forEach((animation) => { animation.currentTime = ${ms}; })`,
  );

/** Слова по сроку, ссылка после 10 с и перезагрузка того же адреса по ней. */
const waitsAndReloads = async (page: BrowserPage) => {
  await rewind(page, 2_100);
  expect(await seen(page, `${BOOT} p`)).toBe(true);
  expect(await page.text(BOOT)).toBe('Загружаем');
  expect(await seen(page, RELOAD)).toBe(false);
  // Скрытая ссылка не берёт фокус.
  await page.press('Tab');
  expect(
    await page.evaluate<boolean>(`document.activeElement.matches('${RELOAD}')`),
  ).toBe(false);

  const before = await topOf(page, `${BOOT} p`);
  await rewind(page, 10_100);
  expect(await seen(page, RELOAD)).toBe(true);
  // «Дольше обычного» встаёт на место «Загружаем», а не под ним.
  expect(await seen(page, `${BOOT} p`)).toBe(false);
  expect(await topOf(page, `${BOOT} .dmg-slow`)).toBe(before);
  const { height, width } = await page.evaluate<{
    height: number;
    width: number;
  }>(`document.querySelector('${RELOAD}').getBoundingClientRect().toJSON()`);
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  await page.tabTo(RELOAD);
  await marked(page);

  await page.untilLoaded(() => page.press('Enter'));

  expect(await kept(page)).toBe(false);
  expect(await page.url()).toBe('/profile?from=link');
};

describe('заготовка страницы servePage до клиента', () => {
  test(
    'сокет не принимается: «Загружаем», потом «Повторить» — тот же адрес',
    async () => {
      // Пропуск не отвечает — `hello` нет; отпускается уборкой, иначе
      // остановка сервера ждала бы начатое.
      const asked = Promise.withResolvers<undefined>();
      const origin = await serve({ known: () => asked.promise });
      stops.push(async () => asked.resolve(undefined));
      const page = await open();
      await page.view({ width: 390, height: 700, theme: 'light' });
      await page.goto(`${origin}/profile?from=link`);

      await waitsAndReloads(page);
    },
    SECONDS,
  );

  test(
    'скрипт не приехал: то же, и при «меньше движения»',
    async () => {
      const origin = await serve({
        assets: (assets) => ({
          ...assets,
          files: new Map(
            [...assets.files].filter(([path]) => path !== assets.entry),
          ),
        }),
      });
      const page = await open();
      await page.view({
        width: 390,
        height: 700,
        theme: 'dark',
        motion: 'reduce',
      });
      await page.goto(`${origin}/profile?from=link`);

      await waitsAndReloads(page);
    },
    SECONDS,
  );

  test(
    'обычная загрузка: клиент заготовку убирает',
    async () => {
      const origin = await serve();
      const page = await open();
      await page.goto(origin);
      await page.waitFor(shown('main', 'taskList'));

      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${BOOT}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'запуск отказал: вместо заготовки слова отказа',
    async () => {
      const origin = await serve({ issue: false });
      const page = await open();
      await page.goto(origin);
      await page.waitFor('body > button.dmg-go');

      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${BOOT}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});
