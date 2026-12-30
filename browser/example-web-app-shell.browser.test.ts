import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { focused, setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  DEAL,
  OPEN_TASKS,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Мелочи каркаса: заголовок вкладки и фокус после перехода, нажатие без связи.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-shell-');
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

/** Дело на главном экране: без него «Выполнить» нет. */
const addTask = async (page: BrowserPage) => {
  const form = `${region('main')} form[data-form="create"]`;
  await unfoldNew(page);
  await setValue(page, `${form} input[name="title"]`, 'Полить цветы');
  await page.click(`${form} button[type="submit"]`);
  await page.waitFor(DEAL);
};

/** Имя приложения — словом: из пакета `browser/` берёт только по именам. */
const APP_NAME = 'Задачник';
const HEADING = `${region('main')} h1`;
const titled = (screen: string) =>
  `document.title === ${JSON.stringify(`${screen} — ${APP_NAME}`)}`;
/** Заголовок области целиком в окне. */
const headingInView = (page: BrowserPage) =>
  page.evaluate<boolean>(`(() => {
    const box = [...document.querySelectorAll('${HEADING}')]
      .find((node) => node.checkVisibility())
      .getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  })()`);
const strip = (text: string) =>
  `document.querySelector('[role="status"] > .dmg-strip')?.textContent.trim() === ${JSON.stringify(text)}`;

describe('web-приложение: переход между разделами', () => {
  test(
    'вкладка названа по разделу, фокус на заголовке, и он виден; «Назад» — прежние',
    async () => {
      const { page } = await started();
      // Низкое окно: список задач прокручивается.
      await page.view({ width: 360, height: 400, theme: 'light' });
      await page.waitUntil(titled('Мои задачи'));
      await page.evaluate('scrollTo(0, document.body.scrollHeight)');
      expect(await page.evaluate<number>('scrollY')).toBeGreaterThan(0);

      await page.mouseClick('nav a[href="/announcements"]');

      await page.waitUntil(titled('Объявления'));
      await page.waitUntil(focused(HEADING));
      expect(await headingInView(page)).toBe(true);

      await page.back();

      await page.waitUntil(titled('Мои задачи'));
      await page.waitUntil(focused(HEADING));
    },
    SECONDS,
  );
});

describe('web-приложение: нажатие без связи', () => {
  test(
    'пробует соединиться; после возврата раздел открыт, действие не отправлено',
    async () => {
      const { fixture, page } = await started();
      await addTask(page);
      const open = await page.evaluate<number>(OPEN_TASKS);
      await fixture.halt();
      await page.waitFor('[data-notice="offline"]');

      await page.mouseClick(DEAL);
      await page.waitUntil(strip('Нет связи. Пробуем соединиться'));
      await page.mouseClick('nav a[href="/announcements"]');
      await page.waitUntil(strip('Нет связи. Пробуем соединиться'));
      await fixture.resume();
      // Как сеть телефона: вернулась — и паузу не ждут.
      await page.evaluate(`dispatchEvent(new Event('online'))`);

      // Раздел объявлений — свой вид без `data-screen`: по полю записи.
      await page.waitFor(`${region('main')} textarea`);
      await page.waitUntil(focused(HEADING));
      await page.waitUntil(
        strip('Связь вернулась. Нажатое без неё не отправлено'),
      );

      await page.mouseClick('nav a[href="/"]');
      await page.waitFor(shown('main', 'taskList'));
      expect(await page.evaluate<number>(OPEN_TASKS)).toBe(open);
      // Следующее нажатие напоминание снимает.
      await page.waitUntil(
        `document.querySelector('[data-notice="unsent"]') === null`,
      );
    },
    SECONDS,
  );
});

describe('web-приложение: телефон боком', () => {
  test(
    'главная кнопка дела видна целиком выше меню, без прокрутки',
    async () => {
      const { fixture, page } = await started();
      await addTask(page);
      // Заново: без заметки «Задача создана», как при обычном открытии.
      await page.goto(`${fixture.origin}/`);
      await page.waitFor(DEAL);
      await page.view({ width: 800, height: 360, theme: 'light' });

      await page.waitUntil(`(() => {
        const deal = document.querySelector('${DEAL}').getBoundingClientRect();
        const menu = document.querySelector('.app-menu').getBoundingClientRect();
        return scrollY === 0 && deal.top >= 0 && deal.bottom <= menu.top;
      })()`);
    },
    SECONDS,
  );
});
