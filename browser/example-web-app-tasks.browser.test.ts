import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  DEAL,
  DONE_TASKS,
  OPEN_TASKS,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Главный экран задач в настоящем Chrome: одно дело, за ним следующее; шаги
// «Запланировать» и «Выполнить несколько»; карточка рядом.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-tasks-');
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

const MAIN = region('main');
const SIDE = region('side');
const form = (name: string) => `${MAIN} form[data-form="${name}"]`;
const TITLE = `${form('create')} input[name="title"]`;
const SEND = `${form('create')} button[type="submit"]`;
const PLAN_TITLE = `${form('plan')} input[name="title"]`;
const SEVERAL = `${MAIN} [data-open="several"]`;
const PLAN = `${MAIN} [data-open="plan"]`;
/** «Отмена» шага. */
const CANCEL = `${MAIN} [data-screen] .dmg-acts > button.dmg-alt`;

const add = async (page: BrowserPage, title: string, open: number) => {
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(SEND);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

const text = (selector: string) =>
  `(document.querySelector('${selector}')?.textContent.trim() ?? null)`;

const HEADING = `${MAIN} h1`;

/** Фокус встал на элемент: ставится после отрисовки. */
const focusedOn = (page: BrowserPage, selector: string) =>
  page.waitUntil(
    `(document.body.dataset.seen = String(performance.now())) && document.activeElement?.matches('${selector}') === true`,
  );

/** Залитые кнопки, которые видно. */
const COLORED = `[...document.querySelectorAll('[data-region] .dmg-go, [data-region] .dmg-even')]
  .filter((button) => button.checkVisibility() && getComputedStyle(button).backgroundColor !== 'rgba(0, 0, 0, 0)')
  .map((button) => button.innerText.trim())`;

describe('главный экран задач', () => {
  test(
    'пусто — вопрос, форма на виду и цветная кнопка; «Сделано» и «Потом» нет',
    async () => {
      const { page } = await started();
      await page.waitFor(SEND);

      expect(await page.evaluate<string>(text(HEADING))).toBe(
        'Что нужно сделать?',
      );
      expect(await page.evaluate<string[]>(COLORED)).toEqual([
        'Создать задачу',
      ]);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${MAIN} details') === null && document.querySelector('${SEVERAL}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'одна открытая — дело без «Потом» и без «Выполнить несколько»; «Новая задача» свёрнута',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);

      expect(await page.evaluate<string>(text(HEADING))).toBe('Хлеб');
      expect(await page.evaluate<string[]>(COLORED)).toEqual(['Выполнить']);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${SEVERAL}') === null && document.querySelector('${MAIN} .app-head') === null && !document.querySelector('${TITLE}').checkVisibility()`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'выполнил дело — встаёт следующее, фокус на заголовке, «Сделано» растёт',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      expect(await page.evaluate<string>(text(HEADING))).toBe('Первая');

      // Мышью, как человек: фокус с «Новой задачи» переходит на нажатое.
      await page.mouseClick(DEAL);

      await page.waitUntil(`${text(HEADING)} === 'Вторая'`);
      await focusedOn(page, HEADING);
      expect(await page.evaluate<number>(DONE_TASKS)).toBe(1);
      expect(
        await page.evaluate<boolean>(
          `[...document.querySelectorAll('${MAIN} summary')].some((line) => line.textContent.trim() === 'Сделано: 1')`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'создал — «Новая задача» свёрнута, фокус на ней; замечание поля оставляет форму открытой',
    async () => {
      const { fixture, page } = await started();
      await add(page, 'Хлеб', 1);
      const summary = `${MAIN} .app-new > summary`;
      const closed = `document.querySelector('${MAIN} .app-new').open === false`;
      // С пустого экрана формы «Новой задачи» ещё не было.
      await add(page, 'Молоко', 2);

      await focusedOn(page, summary);
      expect(await page.evaluate<boolean>(closed)).toBe(true);
      await page.goto(`${fixture.origin}/`);
      await page.waitFor(summary);
      expect(await page.evaluate<boolean>(closed)).toBe(true);

      await unfoldNew(page);
      await page.click(SEND);
      await page.waitFor(`${TITLE}[aria-invalid="true"]`);
      expect(await page.evaluate<boolean>(closed)).toBe(false);
    },
    SECONDS,
  );

  test(
    'предел открытых — причина на месте «Новой задачи», «Запланировать» нет',
    async () => {
      const { page } = await started();
      for (const open of [1, 2, 3]) await add(page, `Дело ${open}`, open);

      await page.waitFor(`${MAIN} .app-why`);
      expect(
        await page.evaluate<string>(text(`${MAIN} .app-why small`)),
      ).not.toBe('');
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${form('create')}') === null && document.querySelector('${PLAN}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'набранное в «Новой задаче» есть в поле «Запланировать»; перезагрузка поле не теряет; «Отмена» — фокус на открывшей',
    async () => {
      const { fixture, page } = await started();
      await add(page, 'Хлеб', 1);
      await unfoldNew(page);
      await setValue(page, TITLE, 'Полить цветы');

      await page.click(PLAN);

      await page.waitFor(PLAN_TITLE);
      await focusedOn(page, HEADING);
      const planned = `document.querySelector('${PLAN_TITLE}')?.value`;
      expect(await page.evaluate<string>(planned)).toBe('Полить цветы');
      // Короткие варианты стоят в ряд, а не столбиком.
      expect(
        await page.evaluate<boolean>(
          `(() => { const [first, second] = document.querySelectorAll('${form('plan')} fieldset .dmg-pick'); return first.offsetTop === second.offsetTop; })()`,
        ),
      ).toBe(true);

      await setValue(page, PLAN_TITLE, 'Полить цветы вечером');
      await page.goto(`${fixture.origin}/`);
      await page.waitFor(PLAN_TITLE);
      await page.waitUntil(`${planned} === 'Полить цветы вечером'`);

      await page.click(CANCEL);

      await focusedOn(page, PLAN);
      expect(await page.evaluate<boolean>(`${planned} === undefined`)).toBe(
        true,
      );
    },
    SECONDS,
  );

  test(
    'запланировал — шаг пройден, поле «Новой задачи» пустое',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);
      await unfoldNew(page);
      await setValue(page, TITLE, 'Полить цветы');
      await page.click(PLAN);
      await page.waitFor(PLAN_TITLE);

      await page.click(`${form('plan')} button[type="submit"]`);
      // Метки обязательны: замечание у поля, шаг на месте.
      await page.waitFor(`${form('plan')} [aria-invalid="true"]`);
      await page.click(`${form('plan')} input[name="labels"]`);
      await page.click(`${form('plan')} button[type="submit"]`);

      await page.waitUntil(`${OPEN_TASKS} === 2`);
      await page.waitFor(TITLE);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${MAIN} .app-new').open`,
        ),
      ).toBe(false);
      expect(
        await page.evaluate<string>(`document.querySelector('${TITLE}').value`),
      ).toBe('');
    },
    SECONDS,
  );

  test(
    'несколько: отметки, свои слова вопроса; «Отмена» снимает отметки и возвращает фокус',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      const boxes = `[...document.querySelectorAll('${MAIN} .app-pick input')]`;
      const marks = () =>
        page.evaluate<boolean[]>(`${boxes}.map((box) => box.checked)`);
      const markBoth = async () => {
        await page.evaluate(`${boxes}[0].click()`);
        await page.waitUntil(`${boxes}[0].checked`);
        await page.evaluate(`${boxes}[1].click()`);
        await page.waitUntil(
          `${text(`${form('completeSelected')} button`)} === 'Выполнить 2\u00a0задачи'`,
        );
      };

      await page.click(SEVERAL);
      await focusedOn(page, HEADING);
      await markBoth();
      await page.click(CANCEL);
      await focusedOn(page, SEVERAL);
      await page.click(SEVERAL);
      expect(await marks()).toEqual([false, false]);

      await markBoth();
      await page.click(`${form('completeSelected')} button`);
      const question = `${MAIN} [data-question]`;
      await page.waitFor(question);
      expect(await page.evaluate<string>(text(HEADING))).toBe(
        'Выполнить 2\u00a0задачи?',
      );
      expect(await page.evaluate<string>(text(`${question} .dmg-sub`))).toBe(
        'Вернуть их в работу не получится',
      );
      await page.click(`${question} .dmg-alt`);
      await focusedOn(page, `${form('completeSelected')} button`);

      await page.click(`${form('completeSelected')} button`);
      await page.click(`${question} .dmg-go`);

      await page.waitUntil(`${DONE_TASKS} === 2`);
      await page.waitUntil(`${text(HEADING)} === 'Что нужно сделать?'`);
    },
    SECONDS,
  );

  test(
    'карточка рядом: свои факты, и цветная кнопка на странице одна',
    async () => {
      const { page } = await started();
      await page.view({ width: 1280, height: 800, theme: 'light' });
      await add(page, 'Хлеб', 1);
      await add(page, 'Молоко', 2);
      await page.click(`${MAIN} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitFor(`${SIDE} .dmg-go`);

      expect(await page.evaluate<string>(text(`${SIDE} h1`))).toBe('Хлеб');
      expect(
        await page.evaluate<string[]>(
          `[...document.querySelectorAll('${SIDE} dt')].map((term) => term.textContent)`,
        ),
      ).toEqual(['Состояние', 'Добавлена']);
      expect(await page.evaluate<string[]>(COLORED)).toEqual(['Выполнить']);
      // Линии «Потом» — во всю колонку, вровень со свёрнутыми строками под ними.
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${MAIN} .app-aside ul').offsetWidth === document.querySelector('${MAIN} .app-aside').offsetWidth`,
        ),
      ).toBe(true);
      // Колонка рядом узкая: дело — во всю её ширину.
      expect(
        await page.evaluate<boolean>(
          `(() => { const button = document.querySelector('${SIDE} .dmg-go'); return button.offsetWidth === button.closest('form').offsetWidth; })()`,
        ),
      ).toBe(true);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${SIDE} form[data-form="assign"]') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    '360 и текст 200 %: «Потом» мельче заголовка дела',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);
      await add(page, 'Молоко', 2);
      await page.view({ width: 360, height: 740, theme: 'light' });
      await page.evaluate(
        `void (document.documentElement.style.fontSize = '200%')`,
      );

      const [deal, part] = await page.evaluate<number[]>(
        `['${MAIN} .app-deal h1', '${MAIN} .app-head .dmg-part'].map((selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize))`,
      );

      expect(part).toBeLessThan(deal ?? 0);
    },
    SECONDS,
  );
});
