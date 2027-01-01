import { afterEach, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { serveSignInPageStand } from '../packages/example/src/runners/web/server/sign-in-page-stand';
import { pageAssets } from '../packages/example/src/runners/web-app/server/page-assets';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';

// Вход и выход через Telegram в настоящем Chrome: `servePage`, клиент
// `main-telegram` и подставной Telegram. Приложение открыто на `localhost`,
// стенд — на `127.0.0.1`: это разные сайты, как приложение и Telegram.

const SECONDS = 30_000;
const APP = '../packages/example/src/runners/web-app';
const DAY_MS = 86_400_000;

const MAIN = '.app-body [data-region="main"]';
const SIGN_IN = `${MAIN} [data-place="signIn"]`;
const SHOWN = `${MAIN} [data-place="shown"] [data-module-status="shown"]`;
/** Кнопка гостя в шапке — мимо листа. */
const HEADER_ENTER = '.app-account > form button';
const PLACE_ENTER = `${SIGN_IN} button[data-enter="telegram"]`;
const NAME = '.app-me > summary';
const TITLE = `${MAIN} form[data-form="create"] input[name="title"]`;
const DRAFTS = `Object.keys(sessionStorage).filter((key) => key.startsWith('dmg:')).length`;

const tmp = useTempDir('browser-sign-in-');
const stops: (() => Promise<unknown> | unknown)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const assetsOf = () =>
  pageAssets({
    entry: resolve(import.meta.dir, APP, 'client/main-telegram.ts'),
    sheets: [
      Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
      resolve(import.meta.dir, APP, 'page-kit/page.css'),
      resolve(import.meta.dir, APP, 'client/app.css'),
    ],
  });
let built: ReturnType<typeof assetsOf> | undefined;

const started = async () => {
  built ??= assetsOf();
  const clock = { ms: Date.now() };
  const stand = await serveSignInPageStand({
    dataDir: tmp().path,
    assets: await built,
    logger: new MemoryLogger(),
    now: () => clock.ms,
  });
  stops.push(() => stand.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const tab = async (width = 360) => {
    const page = await browser.newPage();
    await page.view({ width, height: 800, theme: 'light' });
    return page;
  };
  return { ...stand, clock, tab, page: await tab() };
};

/** Кнопка входа → страница подставного Telegram → ответ на ней. */
const answer = async (
  page: BrowserPage,
  button: string,
  choice: '#yes' | '#no' = '#yes',
) => {
  await page.clickToLoad(button);
  await page.clickToLoad(choice);
};

const signedIn = async (page: BrowserPage) => {
  await page.waitFor(SHOWN);
  await page.waitUntil(
    `document.querySelector('${NAME}')?.innerText.trim() === 'Анна'`,
  );
};

const back = (page: BrowserPage) =>
  page.untilLoaded(async () => {
    await page.evaluate('history.back()');
  });

/**
 * «Назад» на страницу стенда: Chrome достаёт её из памяти, события загрузки нет
 * — ждём адрес.
 */
const backTo = async (page: BrowserPage, origin: string) => {
  await page.evaluate('setTimeout(() => history.back(), 0)');
  for (let left = 100; left > 0; left -= 1) {
    const at = await page.evaluate('location.origin').catch(() => undefined);
    if (at === origin) return;
    await Bun.sleep(50);
  }
  throw new Error(`«Назад» не привёл на ${origin}`);
};

const type = async (page: BrowserPage, text: string) => {
  await page.waitFor(TITLE);
  await page.evaluate(`(() => {
    const field = document.querySelector('${TITLE}');
    field.focus();
    field.value = '';
  })()`);
  await page.insertText(text);
};

const typed = (page: BrowserPage) =>
  page.evaluate<string>(`document.querySelector('${TITLE}').value`);

describe('вход через Telegram в браузере', () => {
  test(
    'гость по прямому адресу входит и видит тот же экран и своё имя',
    async () => {
      const { page, origin, words } = await started();
      await page.goto(`${origin}/assigned`);
      await page.waitFor(PLACE_ENTER);
      expect(await page.text(SIGN_IN)).toContain(words.leaving);

      await answer(page, PLACE_ENTER);

      await signedIn(page);
      expect(await page.url()).toBe('/assigned');
    },
    SECONDS,
  );

  test(
    'шапка гостя: узко «Войти» в одну строку, широко — полные слова',
    async () => {
      const { page, origin } = await started();
      await page.goto(origin);
      await page.waitFor(HEADER_ENTER);
      const box = (selector: string) =>
        page.evaluate<{ w: number; h: number }>(`(() => {
          const { width, height } = document.querySelector('${selector}').getBoundingClientRect();
          return { w: width, h: height };
        })()`);

      expect(await page.text(HEADER_ENTER)).toBe('Войти');
      expect((await page.accessibility(HEADER_ENTER)).name).toBe(
        'Войти через Telegram',
      );
      expect((await page.accessibility(NAME)).name).toBe('Настройки');
      for (const selector of [HEADER_ENTER, NAME]) {
        const { w, h } = await box(selector);
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      }
      // Одна строка: выше кнопка только в две. Имя приложения цело, вбок не едет.
      expect((await box(HEADER_ENTER)).h).toBeLessThan(60);
      expect(
        await page.evaluate<boolean>(`(() => {
          const name = document.querySelector('.app-brand > span');
          return name.scrollWidth <= name.clientWidth
            && document.documentElement.scrollWidth <= innerWidth;
        })()`),
      ).toBe(true);

      await page.view({ width: 1280, height: 800, theme: 'light' });

      expect(await page.text(HEADER_ENTER)).toBe('Войти через Telegram');
    },
    SECONDS,
  );

  test(
    'набранное гостем переходит вошедшему',
    async () => {
      const { page, origin, anna } = await started();
      // Гостю в этом приложении набирать негде: запись черновика берётся у
      // вошедшего и кладётся вкладке гостя под его владельцем.
      await page.goto(origin);
      await answer(page, HEADER_ENTER);
      await signedIn(page);
      await type(page, 'Набрано гостем');
      const [key, value] = await page.evaluate<[string, string]>(
        `Object.entries(sessionStorage).find(([, text]) => text.includes('Набрано гостем'))`,
      );
      await page.click(NAME);
      await page.untilLoaded(() =>
        page.click('.app-me form[action="/_leave"] button'),
      );
      await page.waitFor(HEADER_ENTER);
      expect(await page.evaluate<number>(DRAFTS)).toBe(0);
      const guest = key.replace(encodeURIComponent(anna), 'guest');
      expect(guest).not.toBe(key);
      await page.evaluate(
        `sessionStorage.setItem(${JSON.stringify(guest)}, ${JSON.stringify(value)})`,
      );

      await answer(page, HEADER_ENTER);

      await signedIn(page);
      expect(await typed(page)).toBe('Набрано гостем');
    },
    SECONDS,
  );

  test(
    'отказ → «Ты не вошёл», «Войти ещё раз» → вход на прежнем месте',
    async () => {
      const { page, origin, words } = await started();
      await page.goto(`${origin}/assigned`);

      await answer(page, PLACE_ENTER, '#no');

      expect(await page.text('h1')).toBe(words.outcomes.denied.heading);
      await answer(page, 'form button');
      await signedIn(page);
      expect(await page.url()).toBe('/assigned');
    },
    SECONDS,
  );

  test(
    'ушёл в Telegram, вернулся «Назад», нажал «Войти» снова — вошёл',
    async () => {
      const { page, origin } = await started();
      await page.goto(`${origin}/assigned`);
      await page.clickToLoad(PLACE_ENTER);
      await back(page);

      await answer(page, PLACE_ENTER);

      await signedIn(page);
      expect(await page.url()).toBe('/assigned');
    },
    SECONDS,
  );

  test(
    '«Назад» после входа и ответ ещё раз — не пустая страница и один обмен',
    async () => {
      const { page, origin, stand, words } = await started();
      await page.goto(`${origin}/assigned`);
      await answer(page, PLACE_ENTER);
      await signedIn(page);

      // Прежняя запись истории — страница Telegram: там отвечают ещё раз.
      await backTo(page, stand.origin);
      await page.clickToLoad('#yes');

      expect(await page.text('h1')).toBe(words.outcomes.lost.heading);
      expect(stand.tokenCalls).toBe(1);
    },
    SECONDS,
  );

  test(
    '«Выйти» в одной вкладке — другая ушла: сокет закрыт, набранного нет',
    async () => {
      const { page, origin, tab } = await started();
      await page.goto(origin);
      await answer(page, HEADER_ENTER);
      await signedIn(page);
      const other = await tab();
      // Закрытие первого сокета вкладки переживает перезагрузку в хранилище.
      await other.beforeLoad(`
        const Real = WebSocket;
        window.WebSocket = class extends Real {
          constructor(...args) {
            super(...args);
            this.addEventListener('close', () => localStorage.setItem('closed', '1'));
          }
        };`);
      await other.goto(origin);
      await signedIn(other);
      await type(page, 'Своё в первой');
      await type(other, 'Своё во второй');

      await page.click(NAME);
      // Обе вкладки перезагружаются: первая — выйдя, вторая — по отметке.
      await other.untilLoaded(() =>
        page.untilLoaded(() =>
          page.click('.app-me form[action="/_leave"] button'),
        ),
      );

      for (const one of [page, other]) {
        await one.waitFor(HEADER_ENTER, 10_000);
        expect(await one.evaluate<number>(DRAFTS)).toBe(0);
      }
      expect(
        await other.evaluate<string>("localStorage.getItem('closed')"),
      ).toBe('1');
    },
    SECONDS,
  );

  test(
    'recheck() после forgetPerson — «Вход закончился», показанное на месте',
    async () => {
      const { page, origin, passes, server, anna } = await started();
      await page.goto(origin);
      await answer(page, HEADER_ENTER);
      await signedIn(page);

      passes.forgetPerson(anna);
      await server.recheck();

      const strip = '[data-notice="signed-out"]';
      await page.waitFor(strip, 10_000);
      await page.waitFor(SHOWN);
      // «Войти» полосы — сама форма входа.
      await answer(page, `${strip} form[action="/_enter"] button`);
      await signedIn(page);
    },
    SECONDS,
  );

  test(
    'пропуск закрыт, вошёл другой в том же браузере — на возврате экран прежнего уходит',
    async () => {
      const { page, origin, passes, server, anna, second, tab } =
        await started();
      await page.goto(origin);
      await answer(page, HEADER_ENTER);
      await signedIn(page);
      await type(page, 'Набрано Анной');
      passes.forgetPerson(anna);
      await server.recheck();
      const strip = '[data-notice="signed-out"]';
      await page.waitFor(strip, 10_000);

      // Возврат, пока никто не вошёл: вкладка и набранное на месте.
      const other = await tab();
      await other.front();
      await page.front();
      await Bun.sleep(1000);
      expect(await typed(page)).toBe('Набрано Анной');

      await other.front();
      await other.goto(origin);
      await other.waitFor(HEADER_ENTER);
      await other.clickToLoad(HEADER_ENTER);
      await other.clickToLoad(second);
      await other.waitUntil(
        `document.querySelector('${NAME}')?.innerText.trim() === 'Борис'`,
      );
      // Пока на вкладку не вернулись, на ней прежнее.
      expect(await page.text(NAME)).toBe('Анна');

      await page.untilLoaded(() => page.front());

      await page.waitUntil(
        `document.querySelector('${NAME}')?.innerText.trim() === 'Борис'`,
        10_000,
      );
      await page.waitFor(TITLE);
      expect(await typed(page)).toBe('');
    },
    SECONDS,
  );

  test(
    'открытие страницы продлевает пропуск вошедшего',
    async () => {
      const { page, origin, clock } = await started();
      await page.beforeLoad(`
        const ask = window.fetch.bind(window);
        window.fetch = async (url, init) => {
          const response = await ask(url, init);
          if (url === '/_guest') document.documentElement.dataset.renewed = '';
          return response;
        };`);
      await page.goto(origin);
      await answer(page, HEADER_ENTER);
      await signedIn(page);

      // Два открытия через 80 дней: без продления пропуск в 90 дней умер бы.
      for (let visit = 0; visit < 2; visit += 1) {
        clock.ms += 80 * DAY_MS;
        await page.goto(origin);
        await page.waitFor('html[data-renewed]');
        await signedIn(page);
      }
    },
    SECONDS,
  );
});
