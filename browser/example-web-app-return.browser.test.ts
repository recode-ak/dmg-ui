import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { OPEN_TASKS, region, shown, unfoldNew } from './example-web-app.probes';

// Возврат на вкладку настоящей сменой вкладок: сигналы заглушены, поэтому
// записанное в другой вкладке приносит только перечитывание по возврату.

const SECONDS = 30_000;
/** Дольше срока перечитывания и ответа локального сервера. */
const SETTLE_MS = 800;
const tmp = useTempDir('example-web-app-return-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const MAIN = region('main');
const TITLE = `${MAIN} form[data-form="create"] input[name="title"]`;
const SEND = `${MAIN} form[data-form="create"] button[type="submit"]`;
const NEW = `${MAIN} details.app-new`;
const QUESTION = `${MAIN} [data-question]`;
const has = (title: string) =>
  `document.querySelector('${MAIN}').textContent.includes(${JSON.stringify(title)})`;
/** Отправленные чтения списка. */
const ASKED = 'window.__asked';
/** Отвеченные; отметка на `<html>` будит `waitUntil`. */
const READS = 'window.__reads';

/** Ответ-отказ «нет доступа», как его шлёт сервер. */
const DENIED = JSON.stringify({
  ok: false,
  error: {
    code: 'ACCESS_DENIED',
    kind: 'access',
    payload: { rule: 'canList', denyMessage: 'Задачи закрыты.' },
  },
});

/**
 * Сигналы сервера до страницы не доходят; ответы на чтения списка считаются —
 * после того, как страница успела отрисовать прочитанное.
 */
const DEAF = `(() => {
  window.__asked = 0;
  window.__reads = 0;
  const asked = new Set();
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    const message = JSON.parse(data);
    if (message.kind === 'call' && message.call.uc === 'listTasks') {
      asked.add(message.id);
      window.__asked += 1;
    }
    send.call(this, data);
  };
  const onmessage = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
  Object.defineProperty(WebSocket.prototype, 'onmessage', {
    ...onmessage,
    set(handler) {
      onmessage.set.call(this, (received) => {
        let event = received;
        const message = JSON.parse(event.data);
        if (message.kind === 'signal') return;
        // Права на список отняты: вместо ответа — отказ.
        if (window.__denied && asked.has(message.id)) {
          event = { data: JSON.stringify({ ...message, result: ${DENIED} }) };
        }
        handler(event);
        if (message.kind !== 'result' || !asked.delete(message.id)) return;
        setTimeout(() => {
          window.__reads += 1;
          document.documentElement.dataset.reads = String(window.__reads);
        }, 200);
      });
    },
  });
})()`;

const add = async (page: BrowserPage, title: string, open: number) => {
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(SEND);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

/**
 * Глухая вкладка с открытыми задачами `titles`. Открытых вместе с задачей из
 * другой вкладки — не больше трёх: с третьей форма создания гаснет.
 */
const started = async (...titles: string[]) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.beforeLoad(DEAF);
  await fixture.open(page);
  await page.waitFor(shown('main', 'taskList'));
  for (const [at, title] of titles.entries()) await add(page, title, at + 1);
  /** Другая вкладка впереди этой; `title` — добавить там задачу. */
  const away = async (title?: string) => {
    const other = await browser.newPage();
    await other.goto(fixture.origin);
    await other.front();
    await page.waitUntil('window.__hidden');
    await page.evaluate('window.__hidden = false');
    if (title !== undefined) await add(other, title, titles.length + 1);
  };
  await page.evaluate(`(() => {
    window.__hidden = false;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') return;
      window.__hidden = true;
      document.documentElement.dataset.hidden = 'yes';
    });
  })()`);
  return { page, away };
};

describe('web-приложение: возврат на вкладку', () => {
  test(
    'те же данные — на странице не меняется ничего',
    async () => {
      const { page, away } = await started('Первая', 'Вторая');
      await away();
      await page.evaluate(`(() => {
        window.__changes = [];
        new MutationObserver((records) => {
          window.__changes.push(...records.map((record) => record.type + ' ' + record.target.nodeName));
        }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      })()`);
      // Счёт отправленных: ответы скрытой вкладке ещё могут быть не сочтены.
      const before = await page.evaluate<number>(ASKED);

      await page.front();
      await page.waitUntil(`${READS} > ${before}`);

      expect(await page.evaluate<string[]>('window.__changes')).toEqual([]);
      // Смена вкладки даёт и `visibilitychange`, и `focus`: чтение одно.
      expect(await page.evaluate<number>(ASKED)).toBe(before + 1);
    },
    SECONDS,
  );

  test(
    'добавленное в другой вкладке видно; фокус, набранное, раскрытое и прокрутка те же',
    async () => {
      const { page, away } = await started('Первая');
      // Окно ниже страницы: есть что прокрутить.
      await page.view({ width: 1280, height: 360, theme: 'light' });
      await unfoldNew(page);
      await setValue(page, TITLE, 'Набранное');
      await page.evaluate(
        `document.querySelector(${JSON.stringify(TITLE)}).focus()`,
      );
      const scrolled = await page.evaluate<number>(
        '(() => { scrollTo(0, document.documentElement.scrollHeight); window.__field = document.activeElement; return scrollY; })()',
      );
      expect(scrolled).toBeGreaterThan(0);
      await away('Из другой вкладки');
      expect(await page.evaluate<boolean>(has('Из другой вкладки'))).toBe(
        false,
      );

      await page.front();
      await page.waitUntil(has('Из другой вкладки'));

      expect(
        await page.evaluate<unknown>(
          `({ same: document.activeElement === window.__field, value: window.__field.value, open: document.querySelector('${NEW}').open, scrollY })`,
        ),
      ).toEqual({
        same: true,
        value: 'Набранное',
        open: true,
        scrollY: scrolled,
      });
    },
    SECONDS,
  );

  test(
    'отказ вместо экрана: тот же ответ не меняет ничего, доступ вернулся — экран открылся',
    async () => {
      const { page, away } = await started('Первая');
      const back = async () => {
        const before = await page.evaluate<number>(ASKED);
        await page.front();
        await page.waitUntil(`${READS} > ${before}`);
      };
      await page.evaluate('window.__denied = true');
      await away();
      await back();
      await page.waitUntil(has('Задачи закрыты.'));
      await away();
      await page.evaluate(`(() => {
        window.__changes = [];
        new MutationObserver((records) => {
          window.__changes.push(...records.map((record) => record.type + ' ' + record.target.nodeName));
        }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      })()`);

      await back();

      expect(await page.evaluate<string[]>('window.__changes')).toEqual([]);
      await page.evaluate('window.__denied = false');
      await away();
      await back();
      await page.waitUntil(has('Первая'));
    },
    SECONDS,
  );

  test(
    'вопрос «Да/Нет» возврат не снимает; после «Нет» новое видно',
    async () => {
      const { page, away } = await started('Первая', 'Вторая');
      await page.click(`${MAIN} [data-open="several"]`);
      await page.click(`${MAIN} .app-pick input`);
      await page.waitUntil(
        `document.querySelector('${MAIN} form[data-form="completeSelected"] button').textContent.includes('1')`,
      );
      await page.click(`${MAIN} form[data-form="completeSelected"] button`);
      await page.waitFor(QUESTION);
      await away('Из другой вкладки');
      const before = await page.evaluate<number>(ASKED);

      await page.front();
      await Bun.sleep(SETTLE_MS);

      expect(await page.evaluate<number>(ASKED)).toBe(before);
      await page.waitFor(QUESTION);
      await page.click(`${QUESTION} .dmg-alt`);
      await page.waitUntil(has('Из другой вкладки'));
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${QUESTION}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});
