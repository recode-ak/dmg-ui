import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  follow,
  leaveApp,
  openByAddress,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Гость, объявления, люди: лист под именем, вход на месте раздела, профиль и
// карточка учётной записи рядом.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-screens-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (person: string | null = 'anna') => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page, '/', person);
  return { fixture, browser, page };
};

const MAIN = region('main');
const SIDE = region('side');
const SHEET_OPEN = `document.querySelector('.app-me').open`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/** Что человек видит на странице. */
const seen = (page: BrowserPage) =>
  page.evaluate<string>('document.body.innerText');

/** Поля без видимой подписи. */
const UNLABELLED = `[...document.querySelectorAll('input:not([type="checkbox"], [type="hidden"]), textarea, select')]
  .filter((field) => field.checkVisibility())
  .filter((field) => ![...(field.labels ?? [])].some((label) => [...label.querySelectorAll('span, legend')].some((word) => word.checkVisibility() && word.textContent.trim() !== '')))
  .map((field) => field.outerHTML)`;

/** Сколько записей черновиков лежит во вкладке. */
const DRAFTS = `Object.keys(sessionStorage).filter((key) => key.startsWith('dmg:')).length`;

/** Подменить запрос выхода: `body` — что с ним происходит вместо обычного пути. */
const onLeave = (page: BrowserPage, body: string) =>
  page.evaluate(`(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (url !== '/_leave') return real(url, init);
      ${body}
    };
  })()`);

/** Ответ на выход потерян по дороге; `sent` — сервер запрос получил. */
const lost = (page: BrowserPage, sent: boolean) =>
  onLeave(
    page,
    `${sent ? 'await real(url, init);' : ''} throw new TypeError('нет связи');`,
  );

const LEAVE = '.app-me form[action="/_leave"] button';
const NOTE = `sessionStorage.getItem('example-web-app:leaving')`;

/** Набрать в форме новой задачи и не отправлять. */
const typeTitle = async (page: BrowserPage) => {
  const title = `${MAIN} form[data-form="create"] input[name="title"]`;
  await page.waitFor(title);
  await unfoldNew(page);
  await setValue(page, title, 'Секрет');
  expect(await page.evaluate<number>(DRAFTS)).toBeGreaterThan(0);
};

/** Профиль Анны с разделом задач. */
const profile = async (page: BrowserPage) => {
  const title = `${MAIN} form[data-form="create"] input[name="title"]`;
  await page.waitFor(title);
  await unfoldNew(page);
  await setValue(page, title, 'Хлеб');
  await page.click(`${MAIN} form[data-form="create"] button[type="submit"]`);
  await page.waitUntil(`document.querySelector('${MAIN} .app-deal') !== null`);
  await follow(page, '/profile');
  await page.waitFor(`${MAIN} .dmg-rows > li`);
};

describe('лист под именем', () => {
  test(
    'закрывается по Escape, щелчком мимо и переходом по меню',
    async () => {
      const { page } = await started();
      await page.waitFor(shown('main', 'taskList'));
      const open = async () => {
        await page.mouseClick('.app-me > summary');
        await page.waitUntil(SHEET_OPEN);
      };

      await open();
      await page.press('Escape');
      expect(
        await page.evaluate<boolean[]>(
          `[${SHEET_OPEN}, document.activeElement.matches('.app-me > summary')]`,
        ),
      ).toEqual([false, true]);

      await open();
      await page.mouseClick('.app-brand');
      expect(await page.evaluate<boolean>(SHEET_OPEN)).toBe(false);

      await open();
      await follow(page, '/announcements');
      await page.waitFor(`${MAIN} [data-module-status="shown"]`);
      expect(await page.evaluate<boolean>(SHEET_OPEN)).toBe(false);
    },
    SECONDS,
  );

  test(
    'вход закончился: «Войти» в полосе раскрывает лист и ставит фокус',
    async () => {
      const { fixture, browser, page } = await started();
      await page.waitFor(shown('main', 'taskList'));
      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.evaluate(`fetch('/_leave', { method: 'POST' })`);
      await fixture.restart();
      const enter = '[data-notice="signed-out"] button';
      await page.waitFor(enter);

      await page.mouseClick(enter);

      expect(
        await page.evaluate<boolean>(
          `${SHEET_OPEN} && document.activeElement.matches('.app-me [data-enter]')`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});

describe('выход', () => {
  test(
    'вторая вкладка того же человека сама показывает гостя; вход снова её не выкидывает',
    async () => {
      const { fixture, browser, page } = await started();
      await page.waitFor(shown('main', 'taskList'));
      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(shown('main', 'taskList'));
      const guest = `${MAIN} [data-place="signIn"]`;
      await typeTitle(page);
      await typeTitle(other);
      // Ответ пришёл — форма следом не нужна: cookie стёрта самим запросом.
      await page.evaluate(
        `HTMLFormElement.prototype.submit = () => { throw new Error('форма'); }`,
      );

      await leaveApp(page, other);

      await page.waitFor(guest);
      await other.waitFor(guest);
      expect(await other.text('.app-me > summary')).toBe('Войти');
      // Набранного вышедшим не осталось ни в одной вкладке.
      expect(await page.evaluate<number>(DRAFTS)).toBe(0);
      expect(await other.evaluate<number>(DRAFTS)).toBe(0);

      await other.clickToLoad(`${guest} form[action="/_enter/anna"] button`);
      await other.waitFor(shown('main', 'taskList'));
      expect(await other.text('.app-me > summary')).toBe('Анна');
      expect(
        await other.evaluate<number>('Object.keys(localStorage).length'),
      ).toBe(0);
    },
    SECONDS,
  );
});

describe('выход на плохой связи', () => {
  const twoTabs = async () => {
    const { fixture, browser, page } = await started();
    await page.waitFor(shown('main', 'taskList'));
    const other = await browser.newPage();
    await other.goto(fixture.origin);
    await other.waitFor(shown('main', 'taskList'));
    await typeTitle(page);
    await typeTitle(other);
    return { page, other };
  };

  test(
    'сервер выпустил, ответ потерян — соседняя вкладка у гостя, черновиков нет',
    async () => {
      const { page, other } = await twoTabs();
      await lost(page, true);

      await leaveApp(page, other);

      await page.waitFor(`${MAIN} [data-place="signIn"]`);
      await other.waitFor(`${MAIN} [data-place="signIn"]`);
      expect(await page.evaluate<number>(DRAFTS)).toBe(0);
      expect(await other.evaluate<number>(DRAFTS)).toBe(0);
      expect(await page.evaluate<string | null>(NOTE)).toBeNull();
    },
    SECONDS,
  );

  test(
    'сервер запроса не получил — человек на месте, черновик цел',
    async () => {
      const { page } = await twoTabs();
      await lost(page, false);
      // Обычная отправка без связи тоже не дошла: вкладка загружена заново.
      await page.evaluate(
        'HTMLFormElement.prototype.submit = () => location.reload()',
      );

      await page.clickToLoad(LEAVE);

      await page.waitFor(shown('main', 'taskList'));
      expect(await page.text('.app-me > summary')).toBe('Анна');
      expect(await page.evaluate<number>(DRAFTS)).toBeGreaterThan(0);
      expect(await page.evaluate<string | null>(NOTE)).toBeNull();
    },
    SECONDS,
  );

  test(
    'пока ответа нет, кнопка недоступна и говорит «Выходим…»',
    async () => {
      const { page } = await started();
      await page.waitFor(shown('main', 'taskList'));
      await onLeave(page, 'return new Promise(() => {});');

      await page.click('.app-me > summary');
      await page.click(LEAVE);

      await page.waitUntil(
        `document.querySelector('${LEAVE}').disabled && document.querySelector('${LEAVE}').textContent.trim() === 'Выходим…'`,
      );
    },
    SECONDS,
  );
});

describe('гость', () => {
  test(
    'на месте раздела: имя пункта меню, вход равными кнопками, без «Войти»',
    async () => {
      const { page } = await started(null);
      const place = `${MAIN} [data-place="signIn"]`;
      await page.waitFor(place);

      expect(
        await page.evaluate<string[]>(
          `[...document.querySelectorAll('${place} :is(p, h1, button)')].map((part) => part.textContent.trim())`,
        ),
      ).toEqual([
        'Задачи',
        'Войди, чтобы открыть',
        'Вход учебный, без пароля',
        'Я Анна',
        'Я Борис',
      ]);
      await page.clickToLoad(`${place} form[action="/_enter/boris"] button`);
      await page.waitUntil(
        `document.querySelector('.app-me > summary')?.textContent.trim() === 'Борис'`,
      );
    },
    SECONDS,
  );
});

describe('гость на /profile', () => {
  test(
    'по прямому адресу — вход, а не сбой',
    async () => {
      const { fixture, page } = await started(null);

      await page.goto(`${fixture.origin}/profile`);

      await page.waitFor(`${MAIN} [data-place="signIn"]`);
      expect(await seen(page)).not.toContain('Сейчас не получилось');
    },
    SECONDS,
  );
});

describe('объявления', () => {
  test(
    'у поля видимая подпись, вошедшему нигде не сказано войти',
    async () => {
      const { page } = await started();
      await follow(page, '/announcements');
      await page.waitFor(`${MAIN} textarea`);
      await page.waitUntil(`document.querySelector('${MAIN} li') !== null`);

      expect(await page.evaluate<string[]>(UNLABELLED)).toEqual([]);
      expect((await seen(page)).toLowerCase()).not.toContain('войди');
    },
    SECONDS,
  );
});

describe('профиль и учётная запись', () => {
  test(
    'меню одно — у Анны, Бориса и администратора',
    async () => {
      const { page } = await started('boris');
      const menu = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('.app-menu a')].map((item) => item.textContent.trim())`,
        );
      const MENU = ['Задачи', 'Поручения', 'Профиль', 'Объявления'];
      await page.waitFor(shown('main', 'taskList'));
      expect(await menu()).toEqual(MENU);

      await page.click('button[data-rights]');
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
      expect(await menu()).toEqual(MENU);
    },
    SECONDS,
  );

  test(
    'имя заголовком, действия в строке раздела, номер — только раскрытый',
    async () => {
      const { page } = await started();
      await profile(page);
      const rows = () =>
        page.evaluate<string[][]>(
          `[...document.querySelectorAll('${MAIN} .dmg-rows > li')].map((row) => row.innerText.split('\\n').map((line) => line.trim()).filter(Boolean))`,
        );

      expect(
        await page.evaluate<string>(
          `document.querySelector('${MAIN} h1').textContent`,
        ),
      ).toBe('Анна');
      expect(await rows()).toEqual([
        ['Мои задачи', 'Открытых задач: 1', 'Добавить задачу', 'Выполнить все'],
        ['Учётная запись'],
      ]);
      expect(await seen(page)).not.toContain('Карточка');
      expect(await seen(page)).not.toContain('Страница');
      expect(await seen(page)).not.toMatch(UUID);

      await page.click(`${MAIN} [data-about] > summary`);
      await page.waitUntil(
        `document.querySelector('${MAIN} [data-about]').open`,
      );
      expect(await seen(page)).toMatch(UUID);
    },
    SECONDS,
  );

  test(
    '«Учётная запись»: карточка рядом, отмечен «Профиль», на телефоне назад — «Закрыть»',
    async () => {
      const { page } = await started();
      await profile(page);
      const marked = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('.app-menu a[aria-current]')].map((item) => item.textContent.trim())`,
        );
      const address = () =>
        page.evaluate<string>('location.pathname + location.search');
      const account = `${MAIN} form[data-form="accountSection.card"] button`;

      for (const width of [1280, 390]) {
        await page.view({ width, height: 800, theme: 'light' });
        await page.click(account);
        await page.waitFor(shown('side', 'userCard'));

        expect(await address()).toBe('/profile?_side=%2Fuser');
        expect(await marked()).toEqual(['Профиль']);
        expect(
          await page.evaluate<string[]>(
            `[...document.querySelectorAll('${SIDE} section :is(p, h1)')].map((part) => part.textContent.trim())`,
          ),
        ).toEqual(['Учётная запись', 'Анна', 'Активна']);
        expect(await seen(page)).not.toMatch(UUID);
        expect(
          await page.evaluate<boolean>(
            `document.querySelector('${MAIN}').checkVisibility()`,
          ),
        ).toBe(width === 1280);

        await page.click(`${SIDE} button[data-close]`);
        await page.waitUntil(
          `location.pathname + location.search === '/profile' && document.querySelector('${MAIN}').checkVisibility()`,
        );
      }
    },
    SECONDS,
  );

  test(
    'по прямому адресу `/user` карточка в main и не отмечено ничего',
    async () => {
      const { fixture, page } = await started();
      await page.goto(`${fixture.origin}/user`);
      await page.waitFor(shown('main', 'userCard'));

      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('.app-menu a[aria-current]').length`,
        ),
      ).toBe(0);
    },
    SECONDS,
  );
});

// D-UI-272: слова об исходе называют заголовок задачи, поэтому на общей вкладке
// другой человек их видеть не должен.
describe('слова об исходе и смена человека', () => {
  const TITLE_OF_ANNA = 'Тайное дело Анны';
  /** Связь вкладки: при `window.__down` новые сокеты никуда не ведут. */
  const CUTTABLE = `(() => {
    window.__sockets = [];
    window.WebSocket = class extends WebSocket {
      constructor(url, protocols) {
        super(window.__down ? 'ws://127.0.0.1:1' : url, protocols);
        window.__sockets.push(this);
      }
    };
  })()`;
  const COMPLETE = `[...document.querySelectorAll('${MAIN} button')].find((button) => button.textContent.trim() === 'Выполнить')`;
  const inPage = `document.body.innerText.includes(${JSON.stringify(TITLE_OF_ANNA)})`;
  const stored = `Object.values(sessionStorage).some((value) => value.includes(${JSON.stringify(TITLE_OF_ANNA)}))`;
  const said = `[...document.querySelectorAll('.dmg-note')].map((note) => note.textContent).join(' ')`;

  /** Анна нажала «Выполнить», и связь пропала; `near` — соседняя вкладка. */
  const pressedAndCut = async () => {
    const fixture = await ExampleWebAppFixture.start(tmp().path);
    stops.push(() => fixture.stop());
    const browser = await Browser.launch();
    stops.push(() => browser.close());
    const page = await browser.newPage();
    await page.beforeLoad(CUTTABLE);
    await fixture.open(page);
    const title = `${MAIN} form[data-form="create"] input[name="title"]`;
    await page.waitFor(title);
    await unfoldNew(page);
    await setValue(page, title, TITLE_OF_ANNA);
    await page.click(`${MAIN} form[data-form="create"] button[type="submit"]`);
    await page.waitUntil(`${COMPLETE} !== undefined`);
    const near = await browser.newPage();
    await near.goto(fixture.origin);
    await near.waitFor(shown('main', 'taskList'));
    await page.evaluate(`(() => {
      window.__down = true;
      window.__sockets.forEach((socket) => { socket.send = () => {}; });
      ${COMPLETE}.click();
      window.__sockets.forEach((socket) => socket.close());
    })()`);
    await page.waitUntil(
      `(${said}).includes(${JSON.stringify(`«Выполнить — ${TITLE_OF_ANNA}». Связь прервалась`)})`,
    );
    return { fixture, page, near };
  };

  test(
    'в соседней вкладке вошёл Борис — заголовка Анны после связи нет',
    async () => {
      const { page, near } = await pressedAndCut();
      // Выход без отметки вкладкам: первая узнаёт о человеке по новой связи.
      await near.evaluate(`fetch('/_leave', { method: 'POST' })`);
      await near.goto(await near.evaluate<string>('location.origin'));
      await near.clickToLoad(
        `${MAIN} [data-place="signIn"] form[action="/_enter/boris"] button`,
      );
      await near.waitFor(shown('main', 'taskList'));

      // Пришёл другой человек — вкладка перезагружается.
      await page.untilLoaded(() =>
        page.evaluate('void (window.__down = false)'),
      );

      await page.waitFor(shown('main', 'taskList'));
      expect(await page.text('.app-me > summary')).toBe('Борис');
      expect(await page.evaluate<boolean>(inPage)).toBe(false);
      expect(await page.evaluate<boolean>(stored)).toBe(false);
    },
    SECONDS,
  );

  test(
    'Анна вышла в соседней вкладке — заголовка на странице нет',
    async () => {
      const { page, near } = await pressedAndCut();

      await leaveApp(near, page);

      await page.waitFor(`${MAIN} [data-place="signIn"]`);
      expect(await page.evaluate<boolean>(inPage)).toBe(false);
      expect(await page.evaluate<boolean>(stored)).toBe(false);
    },
    SECONDS,
  );
});
