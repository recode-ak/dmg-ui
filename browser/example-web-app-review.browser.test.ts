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
  DONE_TITLES,
  follow,
  OPEN_TASKS,
  openByAddress,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Пути человека, найденные ревью: нажал — и видит, что случилось.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-review-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (setup: ExampleWebAppSetup = {}) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, setup);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.open(page);
  await page.waitFor(shown('main', 'taskList'));
  return { fixture, browser, page };
};

const MAIN = region('main');
const SIDE = region('side');
const form = (name: string) => `${MAIN} form[data-form="${name}"]`;
const TITLE = `${form('create')} input[name="title"]`;

const add = async (page: BrowserPage, title: string, open: number) => {
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(`${form('create')} button[type="submit"]`);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

const OFFLINE = '[data-notice="offline"]';
const NO_OFFLINE = `document.querySelector('${OFFLINE}') === null`;
const focused = (page: BrowserPage, selector: string) =>
  page.evaluate<boolean>(`document.activeElement.matches('${selector}')`);
const fieldValue = (page: BrowserPage, selector: string) =>
  page.evaluate<string>(`document.querySelector('${selector}').value`);

/** Человек печатает, а связь в это время пропадает и возвращается. */
const typeThroughBlink = async (
  { fixture, page }: Awaited<ReturnType<typeof started>>,
  field: string,
) => {
  await page.mouseClick(field);
  await page.insertText('Купить');
  await fixture.halt();
  await page.waitFor(OFFLINE);
  await page.insertText(' хлеб');
  const offline = [await fieldValue(page, field), await focused(page, field)];
  await fixture.resume();
  await page.waitUntil(NO_OFFLINE, 15_000);
  await page.insertText(' и соль');
  return {
    offline,
    back: [await fieldValue(page, field), await focused(page, field)],
  };
};

const TYPED = {
  offline: ['Купить хлеб', true],
  back: ['Купить хлеб и соль', true],
};

const NOTES = `[...document.querySelectorAll('${MAIN} .dmg-note')].filter((note) => note.checkVisibility()).map((note) => note.textContent.trim())`;
const click = (page: BrowserPage, selector: string) =>
  page.click(`${MAIN} ${selector}`);
const CANCEL = '[data-screen] .dmg-acts > button.dmg-alt';

describe('шаг не повторяет прежнюю заметку', () => {
  test(
    '«Задача создана» не стоит ни в «Запланировать», ни в «Выполнить несколько»',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await page.waitUntil(`${NOTES}.length === 1`);
      const [said] = await page.evaluate<string[]>(NOTES);

      await click(page, '[data-open="several"]');
      expect(await page.evaluate<string[]>(NOTES)).toEqual([]);
      await click(page, CANCEL);
      // Заметка о деле никуда не делась: шаг её только не показывал.
      expect(await page.evaluate<string[]>(NOTES)).toEqual([said ?? '']);

      await unfoldNew(page);
      await click(page, '[data-open="plan"]');
      await page.waitFor(form('plan'));
      expect(await page.evaluate<string[]>(NOTES)).toEqual([]);
    },
    SECONDS,
  );

  test(
    'сомнение остаётся и в шаге: есть «Проверить»',
    async () => {
      const app = await started({ delayMs: 1500 });
      const { fixture, page } = app;
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await page.mouseClick(DEAL);
      // Команда на сервере, ответа ещё нет.
      await Bun.sleep(300);
      await fixture.halt();
      await page.waitFor(OFFLINE);
      await fixture.resume();
      await page.waitUntil(NO_OFFLINE, 15_000);
      const check = `[...document.querySelectorAll('${MAIN} button')].filter((button) => button.textContent.trim() === 'Проверить').length`;
      await page.waitUntil(`${check} === 1`);
      const doubt = await page.evaluate<string[]>(NOTES);
      expect(doubt).toHaveLength(1);

      await unfoldNew(page);
      await click(page, '[data-open="plan"]');
      await page.waitFor(form('plan'));

      expect(await page.evaluate<string[]>(NOTES)).toEqual(doubt);
      expect(await page.evaluate<number>(check)).toBe(1);
    },
    SECONDS,
  );
});

const HEADING = `${MAIN} h1`;
const heading = (page: BrowserPage) =>
  page.evaluate<string>(
    `document.querySelector('${HEADING}').textContent.trim()`,
  );
const PLANNING = 'Запланировать задачу';
const PLAN_TITLE = `${form('plan')} input[name="title"]`;

describe('брошенный шаг', () => {
  test(
    '«Запланировать», ставшее недоступным, само потом не открывается',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await unfoldNew(page);
      await click(page, '[data-open="plan"]');
      await page.waitFor(PLAN_TITLE);
      // Третья задача — мимо этого экрана: добавлять больше нельзя.
      await follow(page, '/announcements');
      await page.waitFor(`${MAIN} textarea`);
      await setValue(page, `${MAIN} textarea`, 'Третья');
      await page.click(`${MAIN} form button`);
      await page.waitUntil(
        `document.querySelector('${MAIN}').innerText.includes('Записано')`,
      );
      await follow(page, '/');
      await page.waitFor(`${MAIN} .app-why`);

      await page.mouseClick(DEAL);

      await page.waitUntil(`${DONE_TASKS} === 1`);
      expect(await heading(page)).toBe('Вторая');
    },
    SECONDS,
  );

  test(
    '«Выполнить несколько», ставшее ненужным, само потом не открывается',
    async () => {
      const { fixture, browser, page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await click(page, '[data-open="several"]');
      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(DEAL);
      await other.click(DEAL);
      await page.waitUntil(`${OPEN_TASKS} === 1`);

      await add(page, 'Третья', 2);

      expect(await heading(page)).toBe('Вторая');
    },
    SECONDS,
  );

  test(
    'обрыв и перечитывание по правам шаг не закрывают',
    async () => {
      const { fixture, browser, page } = await started();
      await fixture.open(page, '/', 'boris');
      await add(page, 'Первая', 1);
      await openByAddress(page, '/user');
      await page.waitUntil(
        `document.querySelector('${SIDE}').textContent.includes('видит сам пользователь')`,
      );
      await unfoldNew(page);
      await click(page, '[data-open="plan"]');
      await page.waitFor(PLAN_TITLE);
      await setValue(page, PLAN_TITLE, 'Набранное');
      const kept = async () => [
        await heading(page),
        await fieldValue(page, PLAN_TITLE),
      ];

      await fixture.halt();
      await page.waitFor(OFFLINE);
      expect(await kept()).toEqual([PLANNING, 'Набранное']);
      await fixture.resume();
      await page.waitUntil(NO_OFFLINE, 15_000);

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.click('button[data-rights]');
      await page.waitFor(shown('side', 'userCard'));

      expect(await kept()).toEqual([PLANNING, 'Набранное']);
    },
    SECONDS,
  );
});

describe('«Отмена» в «Запланировать»', () => {
  test(
    'исправленное название возвращается в «Новую задачу»',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await unfoldNew(page);
      await setValue(page, TITLE, 'Полить');
      await click(page, '[data-open="plan"]');
      await page.waitFor(PLAN_TITLE);
      await setValue(page, PLAN_TITLE, 'Полить цветы');

      await click(page, CANCEL);

      await page.waitFor(TITLE);
      expect(await fieldValue(page, TITLE)).toBe('Полить цветы');
      // И снова в шаг: набранное то же.
      await click(page, '[data-open="plan"]');
      await page.waitFor(PLAN_TITLE);
      expect(await fieldValue(page, PLAN_TITLE)).toBe('Полить цветы');
    },
    SECONDS,
  );
});

const RECORD = `${MAIN} form button`;
/** Кнопка залита: главное действие готово. */
const filled = (page: BrowserPage) =>
  page.evaluate<boolean>(
    `getComputedStyle(document.querySelector('${RECORD}')).backgroundColor !== 'rgba(0, 0, 0, 0)'`,
  );
const announcements = async (page: BrowserPage) => {
  await follow(page, '/announcements');
  await page.waitFor(`${MAIN} textarea`);
};

describe('«Записать в задачи»', () => {
  test(
    'без связи — контуром и не нажимается; связь вернулась — записывает',
    async () => {
      const { fixture, page } = await started();
      await announcements(page);
      await setValue(page, `${MAIN} textarea`, 'Записка');
      expect(await filled(page)).toBe(true);

      await fixture.halt();
      await page.waitFor(OFFLINE);
      await page.waitFor(`${RECORD}[aria-disabled="true"]`);
      expect(await filled(page)).toBe(false);
      await page.mouseClick(RECORD);
      expect((await page.evaluate<string[]>(NOTES)).join('')).toBe('');
      await fixture.resume();
      await page.waitUntil(NO_OFFLINE, 15_000);

      await page.waitUntil(
        `!document.querySelector('${RECORD}').hasAttribute('aria-disabled')`,
      );
      expect(await filled(page)).toBe(true);
      await page.mouseClick(RECORD);
      await page.waitUntil(
        `document.querySelector('${MAIN}').innerText.includes('Записано')`,
      );
    },
    SECONDS,
  );

  test(
    'пустое не отправляется, слова — те же, что у «Новой задачи»',
    async () => {
      const { page } = await started();
      const wrong = `[...document.querySelectorAll('${MAIN} [data-kind="wrong"]')].map((note) => note.textContent.trim())`;
      const named = (said: readonly string[]) =>
        said.map((note) => note.split(':')[0]);
      await page.waitFor(TITLE);
      await click(page, 'form[data-form="create"] button[type="submit"]');
      await page.waitFor(`${TITLE}[aria-invalid="true"]`);
      const said = await page.evaluate<string[]>(wrong);
      expect(said).toHaveLength(1);
      await announcements(page);

      await page.mouseClick(RECORD);

      await page.waitFor(`${MAIN} textarea[aria-invalid="true"]`);
      // Слова формы и имя своего поля.
      const own = await page.evaluate<string[]>(wrong);
      expect(named(own)).toEqual(named(said));
      expect(own).toEqual(['Заполни: Что не забыть']);
      expect(await focused(page, `${MAIN} textarea`)).toBe(true);
      await page.insertText('Хлеб');
      expect(await page.evaluate<string[]>(wrong)).toEqual([]);
    },
    SECONDS,
  );
});

const QUESTION = `${MAIN} [data-question]`;

/** Две задачи, отмечена первая, вопрос задан. */
const asked = async (page: BrowserPage) => {
  await add(page, 'Первая', 1);
  await add(page, 'Вторая', 2);
  await click(page, '[data-open="several"]');
  await click(page, '.app-pick input');
  await page.waitUntil(
    `document.querySelector('${form('completeSelected')} button').textContent.includes('1')`,
  );
  await click(page, 'form[data-form="completeSelected"] button');
  await page.waitFor(QUESTION);
};

describe('вопрос о нескольких', () => {
  test(
    'отмеченных не осталось — вопрос снимается сам',
    async () => {
      const { fixture, browser, page } = await started();
      await asked(page);

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(DEAL);
      await other.click(DEAL);

      await page.waitUntil(`document.querySelector('${QUESTION}') === null`);
      expect(await heading(page)).toBe('Вторая');
    },
    SECONDS,
  );

  test(
    'пока «Да» в пути, вопрос стоит; ответ пришёл — задача сделана, шаг закрыт',
    async () => {
      const { page } = await started({ delayMs: 800 });
      await asked(page);

      await page.click(`${QUESTION} .dmg-go`);

      await Bun.sleep(300);
      expect(
        await page.evaluate<string | null>(
          `document.querySelector('${QUESTION} .dmg-go')?.getAttribute('aria-busy') ?? null`,
        ),
      ).toBe('true');
      await page.waitUntil(`${DONE_TASKS} === 1`);
      expect(await heading(page)).toBe('Вторая');
    },
    SECONDS,
  );
});

describe('связь моргнула, пока печатаешь', () => {
  test(
    '«Новая задача»: весь текст в поле, фокус на месте',
    async () => {
      const app = await started();
      await add(app.page, 'Первая', 1);
      await unfoldNew(app.page);

      expect(await typeThroughBlink(app, TITLE)).toEqual(TYPED);
    },
    SECONDS,
  );

  test(
    '«Что не забыть»: весь текст в поле, фокус на месте',
    async () => {
      const app = await started();
      await follow(app.page, '/announcements');
      const field = `${MAIN} textarea`;
      await app.page.waitFor(field);

      expect(await typeThroughBlink(app, field)).toEqual(TYPED);
    },
    SECONDS,
  );
});

describe('карточка рядом', () => {
  test(
    '«Выполнить» в карточке выполняет задачу',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);
      await add(page, 'Молоко', 2);
      await page.mouseClick(`${MAIN} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitFor(`${SIDE} .dmg-go`);

      await page.mouseClick(`${SIDE} .dmg-go`);

      await page.waitUntil(`${DONE_TASKS} === 1`);
      await page.waitUntil(
        `document.querySelector('${SIDE}').innerText.includes('Выполнена')`,
      );
    },
    SECONDS,
  );
});

/** Расстояние по вертикали от низа первого до верха второго, в пикселях. */
const gap = (page: BrowserPage, above: string, below: string) =>
  page.evaluate<number>(
    `Math.round(document.querySelector('${below}').getBoundingClientRect().top - document.querySelector('${above}').getBoundingClientRect().bottom)`,
  );

describe('отступы как в эскизе', () => {
  for (const width of [390, 1280])
    test(
      `${width}: карточка и «Новая задача»`,
      async () => {
        const { page } = await started();
        await page.view({ width, height: 844, theme: 'light' });
        await add(page, 'Полить цветы', 1);
        await unfoldNew(page);
        const field = `${form('create')} .dmg-field`;
        expect(await gap(page, field, `${form('create')} .dmg-acts`)).toBe(16);
        await page.click(`${MAIN} .app-deal .dmg-acts > .dmg-alt`);
        await page.waitFor(`${SIDE} .dmg-go`);
        const run = `${SIDE} form:has(> .dmg-go)`;
        const first = `${SIDE} .dmg-fold:nth-of-type(1)`;
        const second = `${SIDE} .dmg-fold:nth-of-type(2)`;
        expect([
          await gap(page, `${SIDE} .dmg-facts`, run),
          await gap(page, run, first),
          await gap(page, first, second),
        ]).toEqual([36, 20, 0]);
      },
      SECONDS,
    );
});

const SEVERAL = `${MAIN} [data-open="several"]`;
const BOXES = `[...document.querySelectorAll('${MAIN} .app-pick input')]`;
const H1_TEXT = `document.querySelector('${HEADING}')?.textContent.trim()`;

describe('шаги и страницы', () => {
  test(
    'замечание, пришедшее после «Отмены», открывает шаг — иначе его не увидеть',
    async () => {
      const { page } = await started();
      await add(page, 'Хлеб', 1);
      await unfoldNew(page);
      await setValue(page, TITLE, 'Полить цветы');
      await page.click(`${MAIN} [data-open="plan"]`);
      await page.waitFor(PLAN_TITLE);
      // Оба нажатия — в один такт: «Отмена» раньше, чем готово замечание.
      expect(
        await page.evaluate<string>(`(() => {
          document.querySelector('${form('plan')} button[type="submit"]').click();
          document.querySelector('${CANCEL}').click();
          return String(document.querySelectorAll('[aria-invalid="true"]').length);
        })()`),
      ).toBe('0');

      await page.waitFor(`${form('plan')} [aria-invalid="true"]`);
    },
    SECONDS,
  );

  test(
    '«Сделано» дальше десяти: «Дальше» — вторая страница под своим заголовком, «Предыдущая страница» возвращает',
    async () => {
      const { page } = await started();
      for (let done = 1; done <= 11; done += 1) {
        await add(page, `Дело ${done}`, 1);
        await page.click(DEAL);
        await page.waitUntil(`${OPEN_TASKS} === 0`);
      }
      await page.waitUntil(`${DONE_TITLES}.includes('Дело 11')`);
      await page.clickText('Дальше', MAIN);

      await page.waitUntil(`${H1_TEXT} === 'Сделано'`);
      expect(await page.evaluate<number>(DONE_TASKS)).toBe(1);

      await page.clickText('Предыдущая страница', MAIN);
      await page.waitUntil(`${H1_TEXT} === 'Что нужно сделать?'`);
      expect(await page.evaluate<number>(DONE_TASKS)).toBe(10);
    },
    SECONDS,
  );

  test(
    'после «Да» шаг закрыт, хотя открытых осталось две',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await add(page, 'Третья', 3);
      await page.click(SEVERAL);
      await page.waitFor(`${MAIN} .app-pick input`);
      await page.evaluate(`${BOXES}[0].click()`);
      await page.waitUntil(`${BOXES}[0].checked`);
      await page.click(`${form('completeSelected')} button`);
      await page.waitFor(`${MAIN} [data-question]`);

      await page.click(`${MAIN} [data-question] .dmg-go`);

      await page.waitUntil(`${DONE_TASKS} === 1`);
      expect(await heading(page)).toBe('Вторая');
    },
    SECONDS,
  );

  test(
    'открытой осталась одна — шаг «Выполнить несколько» закрывается',
    async () => {
      const { fixture, browser, page } = await started();
      await add(page, 'Первая', 1);
      await add(page, 'Вторая', 2);
      await page.click(SEVERAL);
      await page.waitFor(`${MAIN} .app-pick input`);

      // То же дело выполнено в соседней вкладке.
      const other = await browser.newPage();
      await other.goto(`${fixture.origin}/`);
      await other.waitFor(DEAL);
      await other.click(`${MAIN} [data-open="several"]`);
      await other.waitFor(`${MAIN} [data-screen] .dmg-acts > .dmg-alt`);
      await other.click(CANCEL);
      await other.waitFor(DEAL);
      await other.click(DEAL);

      await page.waitUntil(`${H1_TEXT} === 'Вторая'`);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${MAIN} .app-pick input') === null && document.querySelector('${SEVERAL}') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});

describe('запланировано — «Новая задача» начата заново', () => {
  test(
    'замечание пустой отправки не остаётся рядом с «Задача создана»',
    async () => {
      const { page } = await started();
      await add(page, 'Первая', 1);
      await unfoldNew(page);
      await click(page, 'form[data-form="create"] button[type="submit"]');
      await page.waitFor(`${form('create')} [aria-invalid="true"]`);

      await setValue(page, TITLE, 'Отпуск');
      await click(page, '[data-open="plan"]');
      await page.waitFor(form('plan'));
      await page.click(`${form('plan')} input[name="labels"]`);
      await page.click(`${form('plan')} button[type="submit"]`);
      await page.waitUntil(`${OPEN_TASKS} === 2`);

      await unfoldNew(page);
      expect(await page.evaluate<string[]>(NOTES)).toEqual(['Задача создана']);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${form('create')} [aria-invalid="true"]') === null`,
        ),
      ).toBe(true);
      expect(await fieldValue(page, TITLE)).toBe('');

      // И черновик пуст: набранное не возвращается после загрузки.
      await page.goto(await page.evaluate<string>('location.href'));
      await page.waitFor(TITLE);
      expect(await fieldValue(page, TITLE)).toBe('');
    },
    SECONDS,
  );
});
