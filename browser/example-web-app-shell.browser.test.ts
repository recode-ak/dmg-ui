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
import { BORIS, notesAnna } from './example-web-app-notes.probes';

// Мелочи каркаса: заголовок вкладки и фокус после перехода, нажатие без связи.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-shell-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (key = 'anna') => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page, '/', key);
  await page.waitFor(shown('main', 'taskList'));
  return { fixture, browser, page };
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

const HEAD_TOP = `Math.round(document.querySelector('${region('main')} .app-deal .dmg-sub').getBoundingClientRect().top)`;
/** Зазоры под шапкой: полоса — уведомление — дело, и где кнопка дела. */
const GAPS = `(() => {
  const box = (selector) => document.querySelector(selector).getBoundingClientRect();
  const strip = box('[data-notice="offline"]');
  const note = box('.app-note');
  const head = box('${region('main')} .app-deal .dmg-sub');
  return {
    top: ${HEAD_TOP},
    strip: Math.round(note.top - strip.bottom),
    note: head.top - note.bottom >= 16,
    deal: box('${DEAL}').bottom <= innerHeight,
  };
})()`;

describe('web-приложение: полоса и уведомление на широком', () => {
  test(
    'не слипаются, под уведомлением поле, приход страницу не двигает',
    async () => {
      const { fixture, page } = await started('boris');
      await addTask(page);
      const anna = await notesAnna(fixture.origin);
      stops.push(async () => anna.close());
      await anna.assign('Хлеб', BORIS);
      await page.waitFor('.app-note');
      const still = await page.evaluate<number>(HEAD_TOP);
      await fixture.halt();
      await page.waitFor('[data-notice="offline"]');
      // Пока полоса не показана, страница стоит.
      expect(await page.evaluate<number>(HEAD_TOP)).toBe(still);
      // Полоса показывается с задержкой; смены DOM при этом нет.
      await Bun.sleep(3_500);

      const gaps = await page.evaluate<{ top: number }>(GAPS);
      expect(gaps).toMatchObject({ strip: 8, note: true, deal: true });
      await page.click('.app-note-line > .app-note-hide');
      await page.waitUntil(`document.querySelector('.app-note') === null`);
      expect(await page.evaluate<number>(HEAD_TOP)).toBe(gaps.top);
      await fixture.resume();
    },
    SECONDS,
  );
});

const ASSIGNED = 'nav a[href="/assigned"]';
const marked = `document.querySelector('${ASSIGNED}').getAttribute('aria-current') === 'page'`;
/** Сколько раз на странице стоит экран поручений. */
const SHOWN_ASSIGNED = `document.querySelectorAll('section[data-screen$="/assignedTasks"]').length`;
/** Пункты меню в один ряд и ни одно слово не обрезано. */
const MENU_FITS = `(() => {
  const items = [...document.querySelectorAll('.app-menu a')];
  return items.length === 4
    && new Set(items.map((item) => item.getBoundingClientRect().top)).size === 1
    && items.every((item) => {
      const box = item.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth
        && item.scrollWidth <= item.clientWidth
        && [...item.querySelectorAll('span')].every((word) => word.getClientRects().length <= 1);
    });
})()`;

describe('web-приложение: «Поручения» без уведомления', () => {
  test(
    'скрыл уведомление, перезагрузил — задача находится через меню',
    async () => {
      const { fixture, page } = await started('boris');
      await page.view({ width: 360, height: 740, theme: 'light' });
      const anna = await notesAnna(fixture.origin);
      stops.push(async () => anna.close());
      await anna.assign('Хлеб', BORIS);
      await page.waitFor('.app-note');
      await page.click('.app-note-line > .app-note-hide');
      await page.goto(`${fixture.origin}/`);
      await page.waitFor(shown('main', 'taskList'));
      expect(await page.evaluate<boolean>(MENU_FITS)).toBe(true);
      await page.view({ width: 800, height: 360, theme: 'light' });
      expect(await page.evaluate<boolean>(MENU_FITS)).toBe(true);

      await page.mouseClick(ASSIGNED);

      await page.waitFor(shown('main', 'assignedTasks'));
      await page.waitUntil(marked);
      expect(await page.text(region('main'))).toContain('Хлеб');
      await page.goto(`${fixture.origin}/assigned`);
      await page.waitFor(shown('main', 'assignedTasks'));
      await page.waitUntil(marked);
      expect(await page.text(region('main'))).toContain('Хлеб');
    },
    SECONDS,
  );

  test(
    'открыто рядом ссылкой уведомления, нажат пункт меню — экран один',
    async () => {
      const { fixture, page } = await started('boris');
      const anna = await notesAnna(fixture.origin);
      stops.push(async () => anna.close());
      await anna.assign('Хлеб', BORIS);
      await page.waitFor('.app-note-quick');
      await page.click('.app-note-quick');
      await page.waitFor(shown('side', 'assignedTasks'));

      await page.mouseClick(ASSIGNED);

      await page.waitFor(shown('main', 'assignedTasks'));
      await page.waitUntil(`${SHOWN_ASSIGNED} === 1`);
      await page.waitUntil(marked);
      // «Назад» — на задачи, а не на пару одинаковых.
      await page.back();
      await page.waitFor(shown('main', 'taskList'));
    },
    SECONDS,
  );

  test(
    'пусто — словами',
    async () => {
      const { fixture, page } = await started();
      await page.goto(`${fixture.origin}/assigned`);
      await page.waitFor(shown('main', 'assignedTasks'));
      expect(await page.text(region('main'))).toContain('Задач пока нет');
    },
    SECONDS,
  );
});

describe('web-приложение: «Поручения» гостю', () => {
  test(
    'по адресу — «Войди, чтобы открыть»',
    async () => {
      const fixture = await ExampleWebAppFixture.start(tmp().path);
      stops.push(() => fixture.stop());
      const browser = await Browser.launch();
      stops.push(() => browser.close());
      const page = await browser.newPage();
      await fixture.open(page, '/assigned', null);

      await page.waitUntil(
        `document.querySelector('${region('main')}')?.textContent.includes('Войди, чтобы открыть')`,
      );
    },
    SECONDS,
  );
});

/** Фон каждого кадра с появления `body` и отказы политики содержимого. */
const WATCH = `
  window.frames_ = [];
  window.blocked = [];
  document.addEventListener('securitypolicyviolation', (event) =>
    window.blocked.push(event.violatedDirective));
  const frame = () => {
    if (document.body) window.frames_.push(getComputedStyle(document.documentElement).backgroundColor);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
`;
const SCHEME = 'document.documentElement.style.colorScheme';
const PAPER = 'getComputedStyle(document.documentElement).backgroundColor';
const choose = (theme: string) => `(() => {
  const select = document.querySelector('.app-theme select');
  select.value = '${theme}';
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

describe('web-приложение: тема', () => {
  test(
    'выбранная тёмная — с первого кадра при системной светлой и без отказов политики',
    async () => {
      const { fixture, browser, page } = await started();
      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(shown('main', 'taskList'));
      const light = await page.evaluate<string>(PAPER);

      await page.click('.app-me > summary');
      await page.evaluate(choose('dark'));

      await page.waitUntil(`${PAPER} !== '${light}'`);
      const dark = await page.evaluate<string>(PAPER);
      // Другая вкладка — без перезагрузки.
      await other.waitUntil(`${SCHEME} === 'dark'`);

      // Открыть заново — в передней вкладке: фоновой кадров не рисуют.
      await other.beforeLoad(WATCH);
      await other.goto(`${fixture.origin}/`);
      await other.waitFor(shown('main', 'taskList'));
      await other.evaluate(
        'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))',
      );
      expect(
        await other.evaluate<string[]>('[...new Set(window.frames_)]'),
      ).toEqual([dark]);
      expect(await other.evaluate<string[]>('window.blocked')).toEqual([]);
      expect(
        await other.evaluate<string[]>(
          `[...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.media)`,
        ),
      ).toEqual(['not all', 'all']);
      expect(
        await other.evaluate<string>(
          `document.querySelector('.app-theme select').value`,
        ),
      ).toBe('dark');

      // «Нет связи» — тем же скриптом и тоже по хешу.
      await other.evaluate('navigator.serviceWorker.ready.then(() => true)');
      await fixture.halt();
      await other.goto(`${fixture.origin}/`);
      await other.waitFor('.app-lost');
      expect(await other.evaluate<string>(SCHEME)).toBe('dark');
      expect(await other.evaluate<string[]>('window.blocked')).toEqual([]);
      await fixture.resume();
    },
    SECONDS,
  );
});
