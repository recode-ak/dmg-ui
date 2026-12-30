import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { focused, setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  DEAL,
  follow,
  leaveApp,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Нажал и ушёл: сервис промолчал после ухода или связь пропала при
// открытой карточке — полоса называет действие.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-left-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;
const STRIP = '[data-notice="left-act"]';
const HEADING = `${region('main')} h1`;
/** Профиль встал: экран задач из области снят. */
const PROFILE_SHOWN = `document.querySelector('${DEAL}') === null && document.querySelector('${HEADING}') !== null`;
const CHECK_SHOWN = `[...document.querySelectorAll('${region('main')} button')].some((button) => button.textContent.trim() === 'Проверить')`;

/** Ответ сервиса, который промолчал, — как он приходит по проводу. */
const SILENCE = {
  ok: false,
  error: {
    code: 'SERVICE_UNAVAILABLE',
    kind: 'internal',
    payload: { service: 'tasks' },
  },
};

/** «Выполнить» ждёт `__answer()` и получает молчание сервиса. */
const hold = (page: BrowserPage) =>
  page.evaluate(`(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const message = JSON.parse(data);
      if (message.kind === 'call' && message.call.uc === 'completeTask') {
        const result = ${JSON.stringify(SILENCE)};
        window.__answer = () => this.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ kind: 'result', id: message.id, result }),
        }));
        return;
      }
      send.call(this, data);
    };
  })()`);

/** Нажать «Выполнить» и сразу уйти в профиль; потом сервис отвечает. */
const pressAndLeave = async (page: BrowserPage) => {
  await page.click(DEAL);
  await follow(page, '/profile');
  await page.waitUntil('location.pathname === "/profile"');
  await page.evaluate('window.__answer()');
  await page.waitFor(STRIP);
};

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

/** Страница с одной задачей; `before` — скрипт до загрузки. */
const withTask = async (title: string, before?: string) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  if (before !== undefined) await page.beforeLoad(before);
  await fixture.open(page);
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(SEND);
  await page.waitFor(DEAL);
  return { fixture, browser, page };
};

const opened = async () => {
  const started = await withTask('Первая');
  await hold(started.page);
  return started;
};

/** «Открыть» мышью: кнопка берёт фокус, как у человека, и исчезает с ним. */
const openFromStrip = async (page: BrowserPage) => {
  await page.mouseClick(`${STRIP} [data-left="open"]`);
  await page.waitUntil(CHECK_SHOWN);
  await page.waitUntil(focused(HEADING));
  await page.waitUntil(`document.querySelector('${STRIP}') === null`);
};

describe('web-приложение: нажал и ушёл', () => {
  test(
    '«Открыть» ведёт к «Проверить», фокус на заголовке',
    async () => {
      const { page } = await opened();

      await pressAndLeave(page);
      expect(await page.text(STRIP)).toContain(
        '«Выполнить — Первая» на экране «Мои задачи»',
      );
      await openFromStrip(page);
    },
    SECONDS,
  );

  test(
    '«Открыть», когда профиль уже встал, — фокус на заголовке задач',
    async () => {
      const { page } = await opened();

      await pressAndLeave(page);
      await page.waitUntil(PROFILE_SHOWN);
      await openFromStrip(page);
    },
    SECONDS,
  );

  test(
    '«Скрыть» убирает полосу, фокус на заголовке',
    async () => {
      const { page } = await opened();

      await pressAndLeave(page);
      await page.waitUntil(PROFILE_SHOWN);
      await page.mouseClick(`${STRIP} [data-left="hide"]`);

      await page.waitUntil(`document.querySelector('${STRIP}') === null`);
      await page.waitUntil(focused(HEADING));
    },
    SECONDS,
  );

  test(
    'вышел в соседней вкладке — полосы несделанного не остаётся',
    async () => {
      const { fixture, browser, page } = await opened();
      await pressAndLeave(page);
      const other = await browser.newPage();
      await other.goto(fixture.origin);

      await leaveApp(other, page);

      await page.waitFor(`${region('main')} [data-place="signIn"]`);
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('${STRIP}').length`,
        ),
      ).toBe(0);
    },
    SECONDS,
  );

  test(
    'карточку закрыли без связи: полоса на 360, «Открыть» — после связи',
    async () => {
      // Длиннее 60 знаков и без пробелов: имя в полосе некуда переносить.
      const title = 'Я'.repeat(61);
      const { page } = await withTask(title, CUTTABLE);
      await page.view({ width: 360, height: 740, theme: 'light' });
      await page.click(`${region('main')} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitFor(`${region('side')} .dmg-go`);

      await page.evaluate(`(() => {
        window.__down = true;
        window.__sockets.forEach((socket) => { socket.send = () => {}; });
        document.querySelector('${region('side')} .dmg-go').click();
        window.__sockets.forEach((socket) => socket.close());
      })()`);
      await page.waitFor(`${region('side')} .dmg-note`);
      await page.click(`${region('side')} [data-close]`);
      await page.waitFor(STRIP);

      expect(await page.text(STRIP)).toContain(
        `«Выполнить — ${'Я'.repeat(59)}…» на экране «Задача». Связь прервалась`,
      );
      const has = (name: string) =>
        page.evaluate<boolean>(
          `document.querySelector('${STRIP} [data-left="${name}"]') !== null`,
        );
      expect(await has('open')).toBe(false);
      expect(await has('hide')).toBe(true);
      expect(
        await page.evaluate<number>('document.documentElement.scrollWidth'),
      ).toBeLessThanOrEqual(360);

      await page.evaluate('void (window.__down = false)');
      await page.waitFor(`${STRIP} [data-left="open"]`);
      expect(await page.text(STRIP)).toContain('Проверь, прежде чем повторить');
      await page.mouseClick(`${STRIP} [data-left="open"]`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitUntil(
        `[...document.querySelectorAll('${region('side')} button')].some((button) => button.textContent.trim() === 'Проверить')`,
      );
      await page.waitUntil(`document.querySelector('${STRIP}') === null`);
    },
    SECONDS,
  );
});
