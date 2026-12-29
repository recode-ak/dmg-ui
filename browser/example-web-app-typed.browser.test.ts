import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import {
  ExampleWebAppFixture,
  type ExampleWebAppSetup,
} from './example-web-app.fixture';
import {
  DONE_TASKS,
  DONE_TITLES,
  follow,
  region,
} from './example-web-app.probes';

// Набранное в web-приложении: уход с экрана, перезагрузка и «Назад» текст
// не теряют; двойное нажатие — одна запись.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-typed-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (setup?: ExampleWebAppSetup) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, setup);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page);
  await page.waitFor(TITLE);
  return { fixture, page };
};

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;

const value = (page: BrowserPage) =>
  page.evaluate<string>(
    `document.querySelector(${JSON.stringify(TITLE)}).value`,
  );

/** Поле названия на месте и в нём `text`. */
const holds = async (page: BrowserPage, text: string) => {
  await page.waitFor(TITLE);
  await page.waitUntil(
    `document.querySelector(${JSON.stringify(TITLE)})?.value === ${JSON.stringify(text)}`,
  );
};

/** Ушёл в профиль и вернулся по ссылке меню. */
const awayAndBack = async (page: BrowserPage) => {
  await follow(page, '/profile');
  await page.waitFor(`${region('main')} details`);
  await follow(page, '/');
};

/** Сколько строк основной области называют задачу `title`. */
const rows = (title: string) =>
  `[...document.querySelectorAll('${region('main')} section p, ${region('main')} .app-deal h1')].filter((line) => line.textContent.includes(${JSON.stringify(title)})).length`;

describe('набранное в web-приложении', () => {
  test(
    'текст переживает уход, перезагрузку и «Назад»; создал — поле чистое',
    async () => {
      const { fixture, page } = await started();
      const initial = await value(page);
      await setValue(page, TITLE, 'Недописанная');

      await awayAndBack(page);
      await holds(page, 'Недописанная');

      await page.goto(`${fixture.origin}/`);
      await holds(page, 'Недописанная');

      await follow(page, '/profile');
      await page.waitFor(`${region('main')} details`);
      await page.back();
      await holds(page, 'Недописанная');

      await page.click(SEND);
      await page.waitUntil(`${rows('Недописанная')} > 0`);
      await page.goto(`${fixture.origin}/`);
      await page.waitUntil(`${rows('Недописанная')} > 0`);
      await holds(page, initial);
    },
    SECONDS,
  );

  test(
    'двойное нажатие при медленном сервере — одна запись и без отказа',
    async () => {
      const { page } = await started({ delayMs: 700 });
      await setValue(page, TITLE, 'Одна');
      await page.evaluate(`(() => {
        const button = document.querySelector(${JSON.stringify(SEND)});
        button.click();
        button.click();
      })()`);
      await page.waitUntil(`${rows('Одна')} > 0`);
      expect(await page.evaluate<number>(rows('Одна'))).toBe(1);

      const done = `[...document.querySelectorAll('${region('main')} button')].find((b) => b.textContent.trim() === 'Выполнить')`;
      await page.waitUntil(done);
      await page.evaluate(`(() => {
        const button = ${done};
        button.click();
        button.click();
      })()`);

      await page.waitUntil(`${DONE_TASKS} === 1`);
      expect(await page.evaluate<string[]>(DONE_TITLES)).toEqual(['Одна']);
      expect(await page.evaluate<number>(rows('Одна'))).toBe(1);
      expect(await page.text(`${region('main')}`)).not.toContain(
        'уже выполнена',
      );
    },
    SECONDS,
  );

  test(
    'хранилище бросает — страница работает, набранное переживает уход',
    async () => {
      const { page } = await started();
      await page.evaluate(`Object.defineProperty(window, 'sessionStorage', {
        configurable: true,
        get() { throw new Error('запрещено'); },
      }) && true`);
      await setValue(page, TITLE, 'Без хранилища');

      await awayAndBack(page);
      await holds(page, 'Без хранилища');

      await page.click(SEND);
      await page.waitUntil(`${rows('Без хранилища')} > 0`);
    },
    SECONDS,
  );

  test(
    'другой человек в той же вкладке чужого не видит, первый свой видит',
    async () => {
      const { fixture, page } = await started();
      const initial = await value(page);
      await setValue(page, TITLE, 'Секрет Анны');
      const enter = async (key: string) => {
        await page.evaluate(`fetch('/_enter/${key}', { method: 'POST' })`);
        await page.goto(`${fixture.origin}/`);
      };

      await enter('boris');
      await holds(page, initial);

      await enter('anna');
      await holds(page, 'Секрет Анны');
    },
    SECONDS,
  );

  test(
    'раскрытый блок профиля помнится после перезагрузки',
    async () => {
      const { fixture, page } = await started();
      await follow(page, '/profile');
      const about = `${region('main')} [data-about]:not([hidden])`;
      await page.waitFor(about);
      await page.click(`${about} summary`);
      await page.waitFor(`${about}[open]`);

      await page.goto(`${fixture.origin}/profile`);

      await page.waitFor(`${about}[open]`);
    },
    SECONDS,
  );
});
