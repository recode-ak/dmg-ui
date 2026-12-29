import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { follow, region, shown } from './example-web-app.probes';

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
const form = (name: string) => `${region('main')} form[data-form="${name}"]`;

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
    'вернулся к кнопке, ждущей ответа, — «Отправляем» сразу',
    async () => {
      const { page } = await started();
      await page.click(SEND);
      await page.waitUntil(`${LINES('Открыта')} === 1`);
      // Ответ на «Выполнить» не приходит, остальное идёт.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (JSON.parse(data).call?.uc !== 'completeTask') send.call(this, data);
        };
      })()`);
      const busy = `${region('main')} section li button[aria-busy="true"]`;
      const delay = () =>
        page.evaluate<string>(
          `getComputedStyle(document.querySelector('${busy} > .dmg-busy')).animationDelay`,
        );
      await page.click(`${region('main')} section li .app-acts button`);
      await page.waitFor(busy);
      expect(await delay()).toBe('0.3s');

      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
      await follow(page, '/');
      await page.waitFor(busy);
      expect(await delay()).toBe('0s');
    },
    SECONDS,
  );

  test(
    '«Да» в пути: «Отмену» не нажать, вопрос стоит до ответа',
    async () => {
      const { page } = await started();
      await page.click(SEND);
      await page.waitUntil(`${LINES('Открыта')} === 1`);
      await page.evaluate(
        `${`[...document.querySelectorAll('${region('main')} .app-pick input')]`}[0].click()`,
      );
      await page.click(
        `${region('main')} form[data-form="completeSelected"] button`,
      );
      // Ответ на «Да» не приходит.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (JSON.parse(data).call?.uc !== 'completeTasks') send.call(this, data);
        };
      })()`);
      const question = `${region('main')} [data-question]`;
      await page.click(`${question} .dmg-even`);
      await page.waitFor(`${question} .dmg-even[aria-busy="true"]`);
      const no = `${question} .dmg-alt[aria-disabled="true"]`;
      await page.waitFor(no);

      await page.click(no);
      await Bun.sleep(SETTLE_MS);

      await page.waitFor(question);
    },
    SECONDS,
  );

  test(
    'ссылка с видом главной кнопки — кнопка: высота, без черты; занятая — надписи друг на друге',
    async () => {
      const { fixture, page } = await started();
      // Ответ на создание не приходит.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (JSON.parse(data).call?.uc !== 'createTask') send.call(this, data);
        };
      })()`);
      await page.click(SEND);
      await page.waitFor(`${SEND}[aria-busy="true"]`);
      const tops = await page.evaluate<number[]>(
        `[...document.querySelectorAll('${SEND} > span')].map((span) => span.getBoundingClientRect().top)`,
      );
      expect(tops).toHaveLength(2);
      expect(tops[0]).toBe(tops[1] ?? Number.NaN);

      await page.goto(
        `${fixture.origin}/todo/taskCard?taskId=00000000-0000-4000-8000-0000000000ff`,
      );
      const link = `${region('main')} a.dmg-go`;
      await page.waitFor(link);
      const seen = await page.evaluate<{ height: number; line: string }>(
        `({
          height: document.querySelector('${link}').getBoundingClientRect().height,
          line: getComputedStyle(document.querySelector('${link}')).textDecorationLine,
        })`,
      );
      expect(seen.height).toBeGreaterThanOrEqual(44);
      expect(seen.line).toBe('none');
    },
    SECONDS,
  );

  test(
    'после ответа и «Закрыть» фокус не на body',
    async () => {
      const { page } = await started();
      for (const open of [1, 2]) {
        await page.click(SEND);
        await page.waitUntil(`${LINES('Открыта')} === ${open}`);
      }
      const press = async (element: string) => {
        await page.evaluate(`${element}.focus()`);
        await page.press('Enter');
      };
      const focused = () =>
        page.evaluate<string>(
          `document.activeElement.matches('[data-answer]') ? 'answer' : document.activeElement.tagName + ' ' + (document.activeElement.closest('[data-region]')?.dataset.region ?? '')`,
        );
      const button = (text: string) =>
        `[...document.querySelectorAll('${region('main')} section button')].find((found) => found.innerText.trim() === '${text}')`;

      await press(button('✅ Выполнить'));
      await page.waitUntil(`${LINES('Выполнена')} === 1`);
      await Bun.sleep(SETTLE_MS);
      expect(['answer', 'H1 main']).toContain(await focused());

      // Отметить оставшуюся открытой.
      await page.click(`${region('main')} .app-pick input:not(:checked)`);
      await Bun.sleep(SETTLE_MS);
      await press(
        `document.querySelector('${region('main')} form[data-form="completeSelected"] button')`,
      );
      await page.waitFor(`${region('main')} [data-question]`);
      await press(button('Да'));
      await page.waitUntil(`${LINES('Выполнена')} === 2`);
      await Bun.sleep(SETTLE_MS);
      expect(['answer', 'H1 main']).toContain(await focused());

      await page.click(`${region('main')} section li .app-pick button`);
      await page.waitFor(`${region('side')} [data-close]`);
      await press(`document.querySelector('${region('side')} [data-close]')`);
      await page.waitUntil(
        `document.querySelector('${region('side')} [data-close]') === null`,
      );
      expect(await focused()).toBe('H1 main');
    },
    SECONDS,
  );

  test(
    'отметка пробелом не уводит фокус; отметки во время ответа доходят обе',
    async () => {
      const { page } = await started();
      for (const open of [1, 2]) {
        await page.click(SEND);
        await page.waitUntil(`${LINES('Открыта')} === ${open}`);
      }
      const boxes = `[...document.querySelectorAll('${region('main')} .app-pick input')]`;
      const marks = () =>
        page.evaluate<boolean[]>(`${boxes}.map((box) => box.checked)`);

      await page.evaluate(`${boxes}[0].focus()`);
      await page.press('Space');
      await Bun.sleep(SETTLE_MS);
      expect(
        await page.evaluate<boolean>(`document.activeElement === ${boxes}[0]`),
      ).toBe(true);
      await page.press('Space');
      await Bun.sleep(SETTLE_MS);
      expect(await marks()).toEqual([false, false]);

      // «Выполнить» первой строки в пути: отметка ждёт его в очереди экрана.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          setTimeout(() => send.call(this, data), 1500);
        };
      })()`);
      await page.click(`${region('main')} section li .app-acts button`);
      await page.evaluate(`${boxes}[1].click()`);
      await page.evaluate(`${boxes}[1].click()`);
      expect(
        await page.evaluate<boolean>(`${boxes}.some((box) => box.disabled)`),
      ).toBe(false);
      expect(await marks()).toEqual([false, true]);

      await page.waitUntil(`${LINES('Выполнена')} === 1`);
      // Перечитывание по событию тоже задержано: вопрос задаётся после него.
      await Bun.sleep(3000 + SETTLE_MS);
      // Дошла до экрана, а не осталась только на флажке: «Выполнить
      // выбранные» берёт выбор из состояния экрана.
      await page.click(
        `${region('main')} form[data-form="completeSelected"] button`,
      );
      await page.click(`${region('main')} [data-question] .dmg-even`);
      await page.waitUntil(`${LINES('Выполнена')} === 2`);
    },
    SECONDS,
  );

  test(
    'ответа нет 10 с: видна «Повторить», нажатие открывает экран',
    async () => {
      const { page } = await started();
      // Сокет молчит: чтения нового экрана до сервера не доходят.
      await page.evaluate(`(() => {
        window.send = WebSocket.prototype.send;
        WebSocket.prototype.send = () => {};
      })()`);
      await follow(page, '/profile');
      const retry = `${region('main')} .dmg-slow button`;
      await page.waitFor(retry);
      const seen = () =>
        page.evaluate<boolean>(
          `document.querySelector('${retry}').checkVisibility({ visibilityProperty: true })`,
        );
      expect(await seen()).toBe(false);

      // 10 с не ждём: сроки анимаций перемотаны.
      await page.evaluate(
        `document.querySelector('${region('main')}').getAnimations({ subtree: true }).forEach((animation) => { animation.currentTime = 10_100; })`,
      );
      expect(await seen()).toBe(true);
      const { width, height } = await page.evaluate<{
        width: number;
        height: number;
      }>(`document.querySelector('${retry}').getBoundingClientRect().toJSON()`);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);

      await page.evaluate('WebSocket.prototype.send = window.send');
      await page.mouseClick(retry);

      await page.waitFor(shown('main', 'profileSummary'));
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

  test(
    'рамки у заголовка, заметки и вопроса нет, у кнопки и поля кольцо на месте',
    async () => {
      const { page } = await started();
      const focused = () =>
        page.evaluate<string>(
          `(() => {
            const node = document.activeElement;
            return node.className.split(' ')[0] + ' ' + getComputedStyle(node).outlineStyle;
          })()`,
        );
      // Фокус ставится после отрисовки и DOM не меняет: ждать нечего, кроме
      // срока.
      const settled = async () => {
        await Bun.sleep(SETTLE_MS);
        return focused();
      };
      // Нажатие до ответа на прошлое страница не берёт.
      const answered = () =>
        page.waitUntil(
          `${LINES('Открыта')} === 1 && document.querySelector('${region('main')} [aria-busy="true"]') === null`,
        );
      const BOX = `${region('main')} .app-pick input`;
      const ASK = `${form('completeSelected')} button`;
      const YES = `${region('main')} [data-question] .dmg-even`;

      // С клавиатуры: фокус из кода браузер обводил бы как свой; после
      // щелчка и касания — нет.
      await page.tabTo(`${form('create')} input[name="title"]`);
      expect(await focused()).toBe(' solid');
      await page.tabTo(SEND);
      await page.press('Enter');
      await answered();
      expect(await focused()).toBe('dmg-go solid');
      await page.tabTo(BOX);
      await page.press('Space');
      await page.tabTo(ASK);
      await page.press('Enter');
      expect(await settled()).toBe('app-question none');
      await page.tabTo(YES);
      expect(await focused()).toBe('dmg-even solid');
      await page.press('Enter');
      await page.waitUntil(`${LINES('Выполнена')} === 1`);
      expect(await settled()).toBe('dmg-note none');

      // Заголовок: «✅ Выполнить» исчезает вместе с фокусом, заметки нет.
      await page.press('Tab');
      await page.tabTo(SEND);
      await page.press('Enter');
      await answered();
      await page.tabTo(`${region('main')} section li .app-acts button`);
      await page.press('Enter');
      await page.waitUntil(`${LINES('Выполнена')} === 2`);
      expect(await settled()).toBe('dmg-say none');
    },
    SECONDS,
  );
});
