import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, unfoldNew } from './example-web-app.probes';

// Соединение умерло молча (D-UI-265): страница замечает это сама. Мёртвая
// линия — заглушка в странице: прежний сокет не шлёт и событий не отдаёт,
// новый — настоящий. Сон телефона — `Date.now`, сдвинутый на час.

const SECONDS = 30_000;
/** Срок ответа на `ping` и запас. */
const NOTICE_MS = 12_000;
const tmp = useTempDir('example-web-app-silent-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;
const TYPED = `document.querySelector('${TITLE}').value`;
const listed = (title: string) =>
  `document.querySelector('${region('main')}').textContent.includes(${JSON.stringify(title)})`;
const said = (words: string) =>
  `document.body.innerText.includes(${JSON.stringify(words)})`;
const CHECK_SHOWN = `[...document.querySelectorAll('${region('main')} button')].some((button) => button.textContent.trim() === 'Проверить')`;

/** Журнал сокетов страницы — до её скриптов. */
const RECORD_SOCKETS = `(() => {
  window.__sockets = [];
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      window.__sockets.push(this);
    }
  };
})()`;
const SOCKETS = 'window.__sockets.length';

/** Прежние сокеты умерли молча: ни отправки, ни событий. */
const die = (page: BrowserPage) =>
  page.evaluate(`window.__sockets.forEach((socket) => {
    socket.send = () => {};
    socket.onmessage = null;
    socket.onclose = null;
  })`);

/** Прошёл час, а таймеры стояли. */
const sleepHour = (page: BrowserPage) =>
  page.evaluate(`(() => {
    const now = Date.now;
    Date.now = () => now() + 3_600_000;
  })()`);

/** Достал из кармана: вкладка снова впереди (соседняя вкладка теста её скрыла). */
const comeBack = (page: BrowserPage) =>
  page.evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  })()`);

/** Открытая вкладка с набранным названием; `other` — соседняя. */
const opened = async () => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.beforeLoad(RECORD_SOCKETS);
  await fixture.open(page);
  await page.waitFor(TITLE);
  // На непустом списке: первая задача меняет раскладку, и поле переезжает.
  await setValue(page, TITLE, 'Первая');
  await page.click(SEND);
  await page.waitUntil(listed('Первая'));
  await unfoldNew(page);
  await setValue(page, TITLE, 'Набранное');
  const other = async () => {
    const next = await browser.newPage();
    await next.goto(fixture.origin);
    await next.waitFor(TITLE);
    await unfoldNew(next);
    return next;
  };
  return { page, other };
};

describe('web-приложение: тихий обрыв', () => {
  test(
    'вернулся после сна — новое видно, набранное на месте',
    async () => {
      const { page, other } = await opened();
      const near = await other();
      await die(page);
      await setValue(near, TITLE, 'Из другой вкладки');
      await near.click(SEND);
      await near.waitUntil(listed('Из другой вкладки'));
      expect(await page.evaluate<boolean>(listed('Из другой вкладки'))).toBe(
        false,
      );

      await sleepHour(page);
      await comeBack(page);

      await page.waitUntil(listed('Из другой вкладки'));
      expect(await page.evaluate<string>(TYPED)).toBe('Набранное');
      expect(await page.evaluate<number>(SOCKETS)).toBe(2);
    },
    SECONDS,
  );

  test(
    'нажал в мёртвое — через 10 с обрыв словами с именем дела, после соединения — «Проверить»',
    async () => {
      const { page } = await opened();
      await die(page);

      await page.mouseClick(SEND);

      await page.waitUntil(
        `${said('«Создать задачу». Связь прервалась')} || ${said('«Создать задачу». Получилось ли, пока неизвестно')}`,
        NOTICE_MS,
      );
      await page.waitUntil(CHECK_SHOWN);
      expect(await page.evaluate<number>(SOCKETS)).toBe(2);
    },
    SECONDS,
  );

  test(
    'проснулся и сразу нажал — «не отправлено», записи нет, набранное на месте',
    async () => {
      const { page, other } = await opened();
      await die(page);
      await sleepHour(page);

      await page.mouseClick(SEND);

      await page.waitUntil(said('Нажатое без неё не отправлено'));
      expect(await page.evaluate<number>(SOCKETS)).toBe(2);
      expect(await page.evaluate<string>(TYPED)).toBe('Набранное');
      const near = await other();
      await near.waitUntil(listed('Первая'));
      expect(await near.evaluate<boolean>(listed('Набранное'))).toBe(false);
    },
    SECONDS,
  );
});
