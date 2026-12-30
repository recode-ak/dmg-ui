import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  DEAL,
  focused,
  follow,
  leaveApp,
  region,
  unfoldNew,
} from './example-web-app.probes';

// Нажал и ушёл: сервис промолчал после ухода — полоса называет действие.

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

const opened = async () => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page);
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, 'Первая');
  await page.click(SEND);
  await page.waitFor(DEAL);
  await hold(page);
  return { fixture, browser, page };
};

/** «Открыть» мышью: кнопка берёт фокус, как у человека, и исчезает с ним. */
const openFromStrip = async (page: BrowserPage) => {
  await page.mouseClick(`${STRIP} [data-left="open"]`);
  await page.waitUntil(CHECK_SHOWN);
  expect(await focused(page, HEADING)).toBe(true);
  await page.waitUntil(`document.querySelector('${STRIP}') === null`);
};

describe('web-приложение: нажал и ушёл', () => {
  test(
    '«Открыть» ведёт к «Проверить», фокус на заголовке',
    async () => {
      const { page } = await opened();

      await pressAndLeave(page);
      expect(await page.text(STRIP)).toContain('«Выполнить», «Мои задачи»');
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
      expect(await focused(page, HEADING)).toBe(true);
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

      await page.waitUntil(
        `document.querySelector('.app-me > summary')?.textContent.trim() === 'Войти'`,
      );
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('${STRIP}').length`,
        ),
      ).toBe(0);
    },
    SECONDS,
  );
});
