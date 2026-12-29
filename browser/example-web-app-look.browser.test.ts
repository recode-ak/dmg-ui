import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, shown } from './example-web-app.probes';

// Вид web-приложения в настоящем Chrome: лишнее нажатие не повторяет
// действие, страница не едет вбок, меню на месте.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-look-');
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
  return { fixture, page };
};

const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;
const DONE = '#done';

/** Считать вызовы UC, ушедшие по сокету; чтения не в счёт. */
const countCalls = (page: BrowserPage, uc: string) =>
  page.evaluate(`(() => {
    window.calls = 0;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (JSON.parse(data).call?.uc === '${uc}') window.calls += 1;
      return send.call(this, data);
    };
  })()`);

const calls = (page: BrowserPage) => page.evaluate<number>('window.calls');

/** Строк задач с таким состоянием. */
const LINES = (status: 'Открыта' | 'Выполнена') =>
  `[...document.querySelectorAll('${region('main')} section li small')].filter((line) => line.textContent === '${status}').length`;

/** Дать ответу и лишнему вызову время дойти. */
const SETTLE_MS = 500;

describe('вид web-приложения в Chrome', () => {
  test(
    'второй щелчок и удержанный Enter на «Создать задачу» задач не добавляют',
    async () => {
      const { page } = await started();
      await page.waitFor(SEND);
      await countCalls(page, 'createTask');

      // Двойной щелчок как у человека, затем запоздалый второй — после ответа.
      await page.mouseClick(SEND);
      await page.mouseClick(SEND, { count: 2 });
      await page.waitUntil(`${LINES('Открыта')} === 1`);
      await page.mouseClick(SEND, { count: 2 });
      await Bun.sleep(SETTLE_MS);
      expect(await calls(page)).toBe(1);

      await page.evaluate(`document.querySelector('${SEND}').focus()`);
      await page.hold('Enter', 5);
      await page.waitUntil(`${LINES('Открыта')} === 2`);
      await Bun.sleep(SETTLE_MS);
      expect(await calls(page)).toBe(2);
    },
    SECONDS,
  );

  test(
    'второй щелчок по «✅ Выполнить» второго вызова не даёт',
    async () => {
      const { page } = await started();
      await page.click(SEND);
      await page.waitUntil(`${LINES('Открыта')} === 1`);
      await countCalls(page, 'completeTask');
      const mark = () =>
        page.evaluate(
          `[...document.querySelectorAll('${region('main')} section button')].find((button) => button.innerText.trim() === '✅ Выполнить').id = 'done'`,
        );
      await mark();

      await page.mouseClick(DONE);
      await page.mouseClick(DONE, { count: 2 });
      await page.waitUntil(`${LINES('Выполнена')} === 1`);
      await Bun.sleep(SETTLE_MS);

      expect(await calls(page)).toBe(1);
    },
    SECONDS,
  );

  test(
    'узкое и широкое окно: без прокрутки вбок, меню внизу и в шапке',
    async () => {
      const { page } = await started();
      const layout = () =>
        page.evaluate<{ overflow: number; menu: number; height: number }>(
          `({
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            menu: document.querySelector('.app-menu').getBoundingClientRect().top,
            height: innerHeight,
          })`,
        );

      await page.view({ width: 360, height: 740, theme: 'light' });
      const narrow = await layout();
      expect(narrow.overflow).toBe(0);
      expect(narrow.menu).toBeGreaterThan(narrow.height - 100);

      await page.view({ width: 1280, height: 800, theme: 'dark' });
      const wide = await layout();
      expect(wide.overflow).toBe(0);
      expect(wide.menu).toBeLessThan(100);
      expect(
        await page.evaluate<string>(
          `document.querySelector('.app-menu a[aria-current="page"]').getAttribute('href')`,
        ),
      ).toBe('/');
    },
    SECONDS,
  );

  test(
    'текст вдвое крупнее на 360: ничего не обрезано, прокрутка только вниз',
    async () => {
      const { page } = await started();
      await page.view({ width: 360, height: 740, theme: 'light' });
      // Свёрнутая форма со всеми виджетами, и датой тоже.
      await page.click(
        `${region('main')} details:has(form[data-form="plan"]) summary`,
      );

      const spilled = await page.evaluate<{
        overflow: number;
        clipped: readonly string[];
      }>(`(() => {
        document.documentElement.style.fontSize = '200%';
        const parts = '.app-menu a, .app-top summary, .app-brand, .app-faults a, button';
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clipped: [...document.querySelectorAll(parts)]
            .filter((part) => part.checkVisibility() && part.scrollWidth > part.clientWidth + 1)
            .map((part) => part.textContent.trim()),
        };
      })()`);

      expect(spilled).toEqual({ overflow: 0, clipped: [] });
    },
    SECONDS,
  );
});
