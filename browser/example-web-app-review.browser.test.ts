import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  DEAL,
  DONE_TASKS,
  follow,
  OPEN_TASKS,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Пути человека, найденные ревью: нажал — и видит, что случилось.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-review-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async () => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page);
  await page.waitFor(shown('main', 'taskList'));
  return { fixture, browser, page };
};

const MAIN = region('main');
const SIDE = region('side');
const form = (name: string) => `${MAIN} form[data-form="${name}"]`;
const TITLE = `${form('create')} input[name="title"]`;

const add = async (page: BrowserPage, title: string, open: number) => {
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(`${form('create')} button[type="submit"]`);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

const OFFLINE = '[data-notice="offline"]';
const NO_OFFLINE = `document.querySelector('${OFFLINE}') === null`;
const focused = (page: BrowserPage, selector: string) =>
  page.evaluate<boolean>(`document.activeElement.matches('${selector}')`);
const fieldValue = (page: BrowserPage, selector: string) =>
  page.evaluate<string>(`document.querySelector('${selector}').value`);

/** Человек печатает, а связь в это время пропадает и возвращается. */
const typeThroughBlink = async (
  { fixture, page }: Awaited<ReturnType<typeof started>>,
  field: string,
) => {
  await page.mouseClick(field);
  await page.insertText('Купить');
  await fixture.halt();
  await page.waitFor(OFFLINE);
  await page.insertText(' хлеб');
  const offline = [await fieldValue(page, field), await focused(page, field)];
  await fixture.resume();
  await page.waitUntil(NO_OFFLINE, 15_000);
  await page.insertText(' и соль');
  return {
    offline,
    back: [await fieldValue(page, field), await focused(page, field)],
  };
};

const TYPED = {
  offline: ['Купить хлеб', true],
  back: ['Купить хлеб и соль', true],
};

describe('связь моргнула, пока печатаешь', () => {
  test(
    '«Новая задача»: весь текст в поле, фокус на месте',
    async () => {
      const app = await started();
      await add(app.page, 'Первая', 1);
      await unfoldNew(app.page);

      expect(await typeThroughBlink(app, TITLE)).toEqual(TYPED);
    },
    SECONDS,
  );

  test(
    '«Что не забыть»: весь текст в поле, фокус на месте',
    async () => {
      const app = await started();
      await follow(app.page, '/announcements');
      const field = `${MAIN} textarea`;
      await app.page.waitFor(field);

      expect(await typeThroughBlink(app, field)).toEqual(TYPED);
    },
    SECONDS,
  );
});

describe('карточка рядом', () => {
  test(
    '«Выполнить» в карточке выполняет задачу',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);
      await add(page, 'Молоко', 2);
      await page.mouseClick(`${MAIN} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitFor(`${SIDE} .dmg-go`);

      await page.mouseClick(`${SIDE} .dmg-go`);

      await page.waitUntil(`${DONE_TASKS} === 1`);
      await page.waitUntil(
        `document.querySelector('${SIDE}').innerText.includes('Выполнена')`,
      );
    },
    SECONDS,
  );
});
