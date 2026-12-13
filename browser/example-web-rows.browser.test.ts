import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import { setValue } from './example-web.probes';

// Пара действий строки на странице в настоящем Chrome: у строки «Мои задачи»
// — «Открыть» (жест строки) и «✅ Выполнить» (кнопка блока строк списка);
// формы выбора действия строки нет. Нажатие «✅ Выполнить» второй строки
// выполняет задачу своей строки, первая остаётся открытой. Ожидание —
// `waitFor` и `waitUntil`, таймеров нет. Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-rows-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const CREATE_FORM = '.region-main form:has([data-focus-key="submit:create"])';
const TITLE = `${CREATE_FORM} input[name="title"]`;
const ROWS = '.region-main .rows li';

/** Анна вошла, создала задачи `titles` по порядку; строки на странице. */
const listed = async (titles: readonly string[]): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor(CREATE_SUBMIT);
  for (const [index, title] of titles.entries()) {
    await setValue(page, TITLE, title);
    await page.click(CREATE_SUBMIT);
    await page.waitUntil(
      `document.querySelectorAll(${JSON.stringify(ROWS)}).length === ${index + 1}`,
    );
  }
  return page;
};

/** Строки списка: название, выполнена ли, подписи кнопок строки. */
const rowsOf = (page: BrowserPage) =>
  page.evaluate<{ title: string; done: boolean; buttons: string[] }[]>(
    `[...document.querySelectorAll(${JSON.stringify(ROWS)})].map((row) => ({
      title: row.querySelector('.title').textContent,
      done: row.querySelector('.title.done') !== null,
      buttons: [...row.querySelectorAll('button')].map((button) => button.textContent),
    }))`,
  );

describe('действия строки на странице: пара у строки', () => {
  test(
    'у строки «Открыть» и «✅ Выполнить» по одному разу; формы выбора «✅ Выполнить» нет',
    async () => {
      const page = await listed(['Хлеб', 'Молоко']);

      const rows = await rowsOf(page);

      expect(rows.map((row) => row.buttons)).toEqual([
        ['Открыть', '✅ Выполнить'],
        ['Открыть', '✅ Выполнить'],
      ]);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('.region-main [data-focus-key="submit:complete"]') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    '«✅ Выполнить» второй строки — выполнена задача своей строки, первая открыта',
    async () => {
      const page = await listed(['Хлеб', 'Молоко']);
      const [first, second] = await rowsOf(page);

      await page.click(
        '.region-main .rows li:nth-child(2) button[data-focus-key^="row:complete:"]',
      );
      await page.waitUntil(
        `document.querySelectorAll(${JSON.stringify(ROWS)})[1]?.querySelector('.title.done') !== null`,
      );

      const rows = await rowsOf(page);
      expect(rows.map(({ title, done }) => ({ title, done }))).toEqual([
        { title: first?.title ?? '', done: false },
        { title: second?.title ?? '', done: true },
      ]);
    },
    SECONDS,
  );
});
