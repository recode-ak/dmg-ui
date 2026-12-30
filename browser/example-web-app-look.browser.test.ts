import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import {
  ExampleWebAppFixture,
  type ExampleWebAppSetup,
} from './example-web-app.fixture';
import {
  DEAL,
  DONE_TASKS,
  follow,
  OPEN_TASKS,
  openByAddress,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Вид web-приложения в настоящем Chrome: лишнее нажатие не повторяет
// действие, страница не едет вбок, меню на месте.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-look-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (setup?: ExampleWebAppSetup) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, setup);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page);
  await page.waitFor(shown('main', 'taskList'));
  return { fixture, page };
};

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;
const SEVERAL = `${region('main')} [data-open="several"]`;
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

/** Добавляет задачу и ждёт, пока открытых станет `open`. */
const add = async (page: BrowserPage, open: number) => {
  // Секция появляется раньше формы.
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, `Задача ${open}`);
  await page.click(SEND);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

/** Дать ответу и лишнему вызову время дойти. */
const SETTLE_MS = 500;

describe('вид web-приложения в Chrome', () => {
  test(
    'второй щелчок и удержанный Enter на «Создать задачу» задач не добавляют',
    async () => {
      const { page } = await started();
      await page.waitFor(SEND);
      await setValue(page, TITLE, 'Первая');
      await countCalls(page, 'createTask');

      // Двойной щелчок как у человека, затем запоздалый второй — после ответа.
      await page.mouseClick(SEND);
      await page.mouseClick(SEND, { count: 2 });
      await page.waitUntil(`${OPEN_TASKS} === 1`);
      // «Новая задача» раскрыта и названа: лишний щелчок было бы чем записать.
      await unfoldNew(page);
      await setValue(page, TITLE, 'Вторая');
      await page.mouseClick(SEND, { count: 2 });
      await Bun.sleep(SETTLE_MS);
      expect(await calls(page)).toBe(1);

      await page.evaluate(`document.querySelector('${SEND}').focus()`);
      await page.hold('Enter', 5);
      await page.waitUntil(`${OPEN_TASKS} === 2`);
      await Bun.sleep(SETTLE_MS);
      expect(await calls(page)).toBe(2);
    },
    SECONDS,
  );

  test(
    'второй щелчок по «✅ Выполнить» второго вызова не даёт',
    async () => {
      const { page } = await started();
      await add(page, 1);
      await countCalls(page, 'completeTask');
      await page.evaluate(`document.querySelector('${DEAL}').id = 'done'`);

      await page.mouseClick(DONE);
      await page.mouseClick(DONE, { count: 2 });
      await page.waitUntil(`${DONE_TASKS} === 1`);
      await Bun.sleep(SETTLE_MS);

      expect(await calls(page)).toBe(1);
    },
    SECONDS,
  );

  test(
    'вернулся к кнопке, ждущей ответа, — «Отправляем» сразу',
    async () => {
      const { page } = await started();
      await add(page, 1);
      // Ответ на «Выполнить» не приходит, остальное идёт.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (JSON.parse(data).call?.uc !== 'completeTask') send.call(this, data);
        };
      })()`);
      const busy = `${DEAL}[aria-busy="true"]`;
      const delay = () =>
        page.evaluate<string>(
          `getComputedStyle(document.querySelector('${busy} > .dmg-busy')).animationDelay`,
        );
      await page.click(DEAL);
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
      await add(page, 1);
      await add(page, 2);
      await page.click(SEVERAL);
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
      await page.click(`${question} .dmg-go`);
      await page.waitFor(`${question} .dmg-go[aria-busy="true"]`);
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
      await setValue(page, TITLE, 'Без ответа');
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
      for (const open of [1, 2, 3]) await add(page, open);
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

      await press(button('Выполнить'));
      await page.waitUntil(`${DONE_TASKS} === 1`);
      await Bun.sleep(SETTLE_MS);
      expect(['answer', 'H1 main']).toContain(await focused());

      // Отметить одну из оставшихся открытыми.
      await page.click(SEVERAL);
      await page.click(`${region('main')} .app-pick input:not(:checked)`);
      await Bun.sleep(SETTLE_MS);
      await press(
        `document.querySelector('${region('main')} form[data-form="completeSelected"] button')`,
      );
      await page.waitFor(`${region('main')} [data-question]`);
      await press(
        `document.querySelector('${region('main')} [data-question] .dmg-go')`,
      );
      await page.waitUntil(`${DONE_TASKS} === 2`);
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
      for (const open of [1, 2, 3]) await add(page, open);
      await page.click(SEVERAL);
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
      expect(await marks()).toEqual([false, false, false]);
      await page.click(`${region('main')} [data-screen] .dmg-acts > .dmg-alt`);

      // «Выполнить» дела в пути: отметка ждёт его в очереди экрана.
      await page.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          setTimeout(() => send.call(this, data), 1500);
        };
      })()`);
      await page.click(DEAL);
      await page.click(SEVERAL);
      await page.evaluate(`${boxes}[1].click()`);
      await page.evaluate(`${boxes}[1].click()`);
      expect(
        await page.evaluate<boolean>(`${boxes}.some((box) => box.disabled)`),
      ).toBe(false);
      expect(await marks()).toEqual([false, true, false]);

      await page.waitUntil(`${boxes}.length === 2`);
      // Перечитывание по событию тоже задержано: вопрос задаётся после него.
      await Bun.sleep(3000 + SETTLE_MS);
      // Дошла до экрана, а не осталась только на флажке: «Выполнить
      // выбранные» берёт выбор из состояния экрана.
      await page.click(
        `${region('main')} form[data-form="completeSelected"] button`,
      );
      await page.click(`${region('main')} [data-question] .dmg-go`);
      await page.waitUntil(`${DONE_TASKS} === 2`);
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
      // Форма со всеми виджетами, и датой тоже.
      await unfoldNew(page);
      await page.click(`${region('main')} [data-open="plan"]`);
      await page.waitFor(form('plan'));

      const spilled = await page.evaluate<{
        overflow: number;
        clipped: readonly string[];
      }>(`(() => {
        document.documentElement.style.fontSize = '200%';
        document.querySelector('.app-faults').open = true;
        const parts = '.app-menu a, .app-top summary, .app-brand, .app-faults summary, .app-faults a, button';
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
    '360 и текст 200 %: «Выполнить» в кнопке — в одну строку',
    async () => {
      const { page } = await started();
      await page.view({ width: 360, height: 740, theme: 'light' });
      await page.evaluate(`(() => {
        document.documentElement.style.fontSize = '200%';
        const acts = document.createElement('div');
        acts.className = 'dmg-acts';
        acts.innerHTML = '<button type="button" class="dmg-go"><span class="dmg-label">Выполнить</span></button><button type="button" class="dmg-even"><span class="dmg-label">Выполнить</span></button>';
        document.querySelector('${region('main')} section[data-screen]').append(acts);
      })()`);

      // Строк у надписи — столько, сколько разных верхов у кусков текста.
      const lines = await page.evaluate<number[]>(
        `[...document.querySelectorAll('${region('main')} .dmg-acts .dmg-label')].slice(-2).map((label) => {
          const range = document.createRange();
          range.selectNodeContents(label);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        })`,
      );
      expect(lines).toEqual([1, 1]);
    },
    SECONDS,
  );

  test(
    'длинное название переносится, действие строки остаётся справа',
    async () => {
      const { page } = await started();
      // Строка с отметкой и действием — своя: ширины решает только расстановка.
      await page.evaluate(`(() => {
        const list = document.createElement('ul');
        list.className = 'dmg-rows';
        list.id = 'long';
        list.innerHTML = '<li><div class="app-pick"><label class="dmg-pick"><input type="checkbox"></label><p></p></div><div class="app-acts"><button type="button" class="dmg-alt">Выполнить</button></div></li>';
        list.querySelector('p').textContent = 'Записаться к врачу и узнать, какие анализы сдать заранее, чтобы не ходить дважды';
        document.querySelector('${region('main')} section[data-screen]').append(list);
      })()`);
      const beside = () =>
        page.evaluate<boolean>(`(() => {
          const pick = document.querySelector('#long .app-pick').getBoundingClientRect();
          const acts = document.querySelector('#long .app-acts').getBoundingClientRect();
          return acts.left >= pick.right && acts.top < pick.bottom;
        })()`);

      await page.view({ width: 1280, height: 800, theme: 'light' });
      expect(await beside()).toBe(true);

      // Телефон — действие под названием.
      await page.view({ width: 390, height: 800, theme: 'light' });
      expect(await beside()).toBe(false);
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
          `${OPEN_TASKS} === 2 && document.querySelector('${region('main')} [aria-busy="true"]') === null`,
        );
      const BOX = `${region('main')} .app-pick input`;
      const ASK = `${form('completeSelected')} button`;
      const YES = `${region('main')} [data-question] .dmg-go`;
      await add(page, 1);
      await unfoldNew(page);
      await setValue(page, TITLE, 'Вторая');

      // С клавиатуры: фокус из кода браузер обводил бы как свой; после
      // щелчка и касания — нет.
      await page.tabTo(TITLE);
      expect(await focused()).toBe(' solid');
      await page.tabTo(SEND);
      await page.press('Enter');
      await answered();
      expect(await focused()).toBe('dmg-even solid');
      await page.tabTo(SEVERAL);
      await page.press('Enter');
      expect(await settled()).toBe('dmg-say none');
      await page.tabTo(BOX);
      await page.press('Space');
      await page.tabTo(ASK);
      await page.press('Enter');
      expect(await settled()).toBe('app-question none');
      await page.tabTo(YES);
      expect(await focused()).toBe('dmg-go solid');
      await page.press('Enter');
      await page.waitUntil(`${DONE_TASKS} === 1`);
      expect(await settled()).toBe('dmg-note none');

      // Заголовок: «Выполнить» дела исчезает вместе с фокусом, заметки нет.
      await page.press('Tab');
      await page.tabTo(DEAL);
      await page.press('Enter');
      await page.waitUntil(`${DONE_TASKS} === 2`);
      expect(await settled()).toBe('dmg-say none');
    },
    SECONDS,
  );

  test(
    'компьютер: страница 80rem по центру окна',
    async () => {
      const { page } = await started();
      await page.view({ width: 1920, height: 1000, theme: 'light' });

      const found = await page.evaluate<{ width: number; sides: number[] }>(
        `(() => {
          const { left, right, width } = document.querySelector('.app-body').getBoundingClientRect();
          return { width, sides: [left, document.documentElement.clientWidth - right] };
        })()`,
      );

      expect(found).toEqual({ width: 1280, sides: [320, 320] });
    },
    SECONDS,
  );

  test(
    'ширину считает область: «дело и рядом» — две колонки, уже 52rem — одна',
    async () => {
      const { page } = await started();
      // Экраны внутри областей раскладку ещё не берут: кладём её сами.
      await page.evaluate(`(() => {
        const box = document.createElement('div');
        box.className = 'app-beside';
        box.append(document.createElement('div'), document.createElement('div'));
        document.querySelector('${region('main')} section[data-screen]').append(box);
      })()`);
      const columns = () =>
        page.evaluate<number>(
          `getComputedStyle(document.querySelector('.app-beside')).gridTemplateColumns.split(' ').length`,
        );
      expect(await columns()).toBe(2);

      await page.view({ width: 768, height: 1024, theme: 'light' });
      expect(await columns()).toBe(1);

      await page.view({ width: 1280, height: 800, theme: 'light' });
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
      expect(await columns()).toBe(1);
    },
    SECONDS,
  );

  test(
    'цветная кнопка — у области впереди, в другой она контуром и нажимается',
    async () => {
      const { page } = await started();
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
      // У карточки человека кнопок нет: кладём по одной в обе области.
      await page.evaluate(`(() => {
        for (const name of ['main', 'side']) {
          const button = document.createElement('button');
          button.className = 'dmg-go';
          button.id = 'go-' + name;
          document.querySelector('[data-region="' + name + '"]').append(button);
        }
      })()`);
      const filled = (name: string) =>
        page.evaluate<boolean>(
          `getComputedStyle(document.getElementById('go-${name}')).backgroundColor !== 'rgba(0, 0, 0, 0)'`,
        );

      expect([await filled('main'), await filled('side')]).toEqual([
        false,
        true,
      ]);
    },
    SECONDS,
  );

  test(
    'телефон и крупный текст: вбок не едет, имя приложения не ложится на человека, меню у низа окна',
    async () => {
      const { page } = await started();
      const layout = () =>
        page.evaluate<{ overflow: number; overlap: boolean; below: number }>(
          `(() => {
            window.scrollTo(0, 100);
            const box = (selector) => document.querySelector(selector).getBoundingClientRect();
            const brand = box('.app-brand');
            const name = box('.app-brand > span');
            const me = box('.app-me > summary');
            return {
              overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              overlap: Math.max(brand.right, name.right) > me.left && name.top < me.bottom && me.top < name.bottom,
              below: Math.round(innerHeight - box('.app-menu').bottom),
            };
          })()`,
        );
      const good = { overflow: 0, overlap: false, below: 0 };

      await page.view({ width: 390, height: 640, theme: 'light' });
      expect(await layout()).toEqual(good);

      await page.view({ width: 360, height: 640, theme: 'light' });
      await page.evaluate(
        `void (document.documentElement.style.fontSize = '200%')`,
      );
      expect(await layout()).toEqual(good);
    },
    SECONDS,
  );

  test(
    'меню уже 16rem — одни надписи и низкое; в шапке остаётся знак, название слышно',
    async () => {
      const { page } = await started();
      const chrome = () =>
        page.evaluate<{
          icons: number;
          low: boolean;
          targets: boolean;
          name: string;
          seen: boolean;
        }>(`(() => {
          const links = [...document.querySelectorAll('.app-menu a')];
          const name = document.querySelector('.app-brand > span');
          const box = name.getBoundingClientRect();
          return {
            icons: links.filter((link) => link.querySelector('svg')?.checkVisibility()).length,
            low: document.querySelector('.app-menu').offsetHeight <= innerHeight / 4,
            targets: links.every((link) => link.offsetHeight >= 44 && link.offsetWidth >= 44 && link.scrollWidth <= link.clientWidth),
            name: name.textContent,
            // Скрытое для глаз остаётся в дереве доступности: не \`display: none\`.
            seen: getComputedStyle(name).display !== 'none' && getComputedStyle(name).visibility !== 'hidden' && box.width > 1,
          };
        })()`);
      const heard = () =>
        page.evaluate<boolean>(
          `getComputedStyle(document.querySelector('.app-brand > span')).display !== 'none' && getComputedStyle(document.querySelector('.app-brand > span')).visibility === 'visible'`,
        );
      const full = { icons: 4, low: true, targets: true, name: 'Задачник' };

      await page.view({ width: 360, height: 740, theme: 'light' });
      expect(await chrome()).toEqual({ ...full, seen: true });

      await page.evaluate(
        `void (document.documentElement.style.fontSize = '200%')`,
      );
      expect(await chrome()).toEqual({ ...full, icons: 0, seen: false });
      expect(await heard()).toBe(true);
    },
    SECONDS,
  );

  test(
    'шрифт приехал под политикой страницы; казахские буквы — только когда они есть',
    async () => {
      const { page } = await started();
      // Диапазоны приехавших файлов Onest.
      const loaded = () =>
        page.evaluate<string[]>(
          `document.fonts.ready.then(() => [...document.fonts].filter((face) => face.family.includes('Onest') && face.status === 'loaded').map((face) => face.unicodeRange.split(/[-,]/)[0]).sort())`,
        );
      expect(
        await page.evaluate<string>(
          `getComputedStyle(document.body).fontFamily`,
        ),
      ).toStartWith('Onest');
      // Латиница и кириллица.
      expect(await loaded()).toEqual(['U+0', 'U+301']);

      // Загрузка шрифта разметку не меняет: ждать её — `fonts.ready` после
      // раскладки с новой буквой.
      await page.evaluate(
        `(() => { const heading = document.querySelector('${region('main')} h1'); heading.append(' Ә'); void heading.offsetHeight; })()`,
      );
      expect(await loaded()).toEqual(['U+0', 'U+301', 'U+460']);
    },
    SECONDS,
  );

  test(
    'без файлов шрифта страница читается шрифтом системы',
    async () => {
      const { page } = await started({ fontless: true });

      const seen = await page.evaluate<{
        failed: number;
        loaded: number;
        heading: number;
      }>(
        `document.fonts.ready.then(() => ({
          failed: [...document.fonts].filter((face) => face.status === 'error').length,
          loaded: [...document.fonts].filter((face) => face.status === 'loaded').length,
          heading: document.querySelector('${region('main')} h1').getBoundingClientRect().height,
        }))`,
      );

      expect(seen.failed).toBeGreaterThan(0);
      expect(seen.loaded).toBe(0);
      expect(seen.heading).toBeGreaterThan(0);
    },
    SECONDS,
  );

  test(
    'Tab идёт по меню, затем к человеку, затем на экран; список — листом под именем',
    async () => {
      const { fixture, page } = await started();
      await page.goto(`${fixture.origin}/`);
      await page.waitFor(shown('main', 'taskList'));
      const passed: string[] = [];
      for (let step = 0; step < 10 && passed.at(-1) !== 'screen'; step += 1) {
        await page.press('Tab');
        const at = await page.evaluate<string>(
          `(() => {
            const node = document.activeElement;
            if (node.closest('.app-menu')) return 'menu';
            if (node.matches('.app-me > summary')) return 'person';
            return node.closest('${region('main')}') ? 'screen' : node.tagName;
          })()`,
        );
        if (at !== passed.at(-1)) passed.push(at);
      }
      expect(passed).toEqual(['menu', 'person', 'screen']);

      // Раскрытый список экран не сдвигает и из окна не выходит.
      await page.view({ width: 360, height: 640, theme: 'light' });
      const top = `document.querySelector('${region('main')}').getBoundingClientRect().top`;
      const before = await page.evaluate<number>(top);
      await page.click('.app-me > summary');
      const sheet = await page.evaluate<{ left: number; right: number }>(
        `document.querySelector('.app-me > div').getBoundingClientRect().toJSON()`,
      );
      expect(await page.evaluate<number>(top)).toBe(before);
      expect(sheet.left).toBeGreaterThanOrEqual(0);
      expect(sheet.right).toBeLessThanOrEqual(360);
    },
    SECONDS,
  );
});
