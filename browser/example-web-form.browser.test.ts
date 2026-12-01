import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import {
  dropNextCall,
  focused,
  RECORD_SENDS,
  requestIdsOf,
  resubscribedAfter,
  sends,
  setValue,
} from './example-web.probes';

// Отправка формы на странице в настоящем Chrome: форма живёт в ядре и
// отправляется событием, а не нативно (Enter в поле не меняет адрес и не
// перезагружает страницу — секрет не попал бы в адрес); после успеха форма
// новая — новый ключ повтора (`requestId` вызова UC), после обрыва связи
// повтор идёт с прежним; нажатие при неготовой форме на провод ничего не шлёт
// (счётчик `WebSocket.send`, `web-channel-checks.md` §15). Только четыре формы
// учебного набора; новые виджеты — Ф6. Ожидание — `waitFor` и `waitUntil`,
// таймеров нет. Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-form-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const TITLE = '.region-main input[name="title"]';
const PART = '.region-main input[name="part"]';
const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const JUMP_SUBMIT = '.region-main button[data-focus-key="submit:jumpTo"]';
const ROWS = '.region-main .rows li';

/** Анна вошла, список «Мои задачи» загружен, отправки по WebSocket записываются. */
const started = async (): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor(CREATE_SUBMIT);
  await page.evaluate(RECORD_SENDS);
  return page;
};

const rowCount = (count: number) =>
  `document.querySelectorAll(${JSON.stringify(ROWS)}).length === ${count}`;

describe('Enter в поле формы', () => {
  test(
    'готовая форма: отправка событием — задача создана, адрес и страница прежние (нативной отправки нет)',
    async () => {
      const page = await started();
      await page.waitUntil(focused(TITLE));
      await page.evaluate(`window.__alive = 'да'`);
      const before = await page.url();
      await setValue(page, TITLE, 'Хлеб');

      await page.press('Enter');

      await page.waitUntil(rowCount(1));
      expect(await page.url()).toBe(before);
      expect(await page.evaluate<string>('window.__alive')).toBe('да');
      expect(await page.evaluate<string>('location.search')).toBe('');
    },
    SECONDS,
  );

  test(
    'неготовая форма («Часть» пуста): на провод ничего, адрес прежний, замечание раскрыто, фокус в поле',
    async () => {
      const page = await started();
      await page.evaluate(`window.__alive = 'да'`);
      const before = await page.url();
      const sent = await sends(page);
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PART)}).focus()`,
      );
      await page.waitUntil(focused(PART));

      await page.press('Enter');

      await page.waitUntil(
        `document.querySelector(${JSON.stringify(PART)}).closest('.field').querySelectorAll('.issues li').length > 0`,
      );
      expect(await sends(page)).toBe(sent);
      expect(await page.url()).toBe(before);
      expect(await page.evaluate<string>('window.__alive')).toBe('да');
      await page.waitUntil(focused(PART));
    },
    SECONDS,
  );
});

describe('нажатие «Отправить» при неготовой форме', () => {
  test(
    'счётчик WebSocket.send не растёт: ни кликом, ни повторным кликом',
    async () => {
      const page = await started();
      const before = await sends(page);

      await page.click(JUMP_SUBMIT);
      await page.click(JUMP_SUBMIT);

      expect(await sends(page)).toBe(before);
    },
    SECONDS,
  );
});

describe('ключ повтора формы (requestId вызова UC)', () => {
  test(
    'после успеха форма новая: два создания подряд — два разных requestId, поле снова с начальным значением',
    async () => {
      const page = await started();

      await page.clickText('Создать задачу', '.region-main');
      await page.waitUntil(rowCount(1));
      await page.waitUntil(focused(TITLE));
      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(TITLE)}).value`,
        ),
      ).toBe('Новая задача');
      await page.clickText('Создать задачу', '.region-main');
      await page.waitUntil(rowCount(2));

      const ids = await requestIdsOf(page, 'createTask');
      expect(ids).toHaveLength(2);
      expect(ids[0]).not.toBe(ids[1]);
    },
    SECONDS,
  );

  test(
    'повтор после обрыва связи: команда не дошла, форма цела — повторная отправка идёт с тем же requestId',
    async () => {
      const page = await started();
      await page.evaluate(dropNextCall('createTask'));
      await page.clickText('Создать задачу', '.region-main');
      await page.waitUntil(
        `window.__frames.some((text) => text.includes('createTask'))`,
      );
      const dropped = await page.evaluate<number>(
        `window.__frames.findIndex((text) => text.includes('createTask'))`,
      );
      await page.waitUntil(resubscribedAfter(dropped));
      await page.waitUntil(
        `document.querySelector('.region-main').getAttribute('aria-busy') === 'false'
          && !document.querySelector(${JSON.stringify(CREATE_SUBMIT)}).hasAttribute('aria-disabled')
          && !document.querySelector('.region-main').innerText.includes('Нет связи')`,
      );
      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(TITLE)}).value`,
        ),
      ).toBe('Новая задача');

      await page.clickText('Создать задачу', '.region-main');

      await page.waitUntil(rowCount(1));
      const ids = await requestIdsOf(page, 'createTask');
      expect(ids).toHaveLength(2);
      expect(ids[1]).toBe(ids[0]);
    },
    SECONDS,
  );
});
