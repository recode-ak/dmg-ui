import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import {
  attr,
  focused,
  RECORD_SENDS,
  requestIdsOf,
  sends,
  setValue,
} from './example-web.probes';

// Новые виджеты формы на странице в настоящем Chrome, на двух формах учебного
// набора: «Править» карточки (флажки набора с пределом, длинный текст, секрет)
// и «Запланировать» списка (шаговый режим, шкала, радио, флажок). Проверяется
// поведение оболочки: блокировка варианта и отметка, фокус и каретка при
// пересборке, секрет вне разметки, шаги и отправка целиком. Ожидание —
// `waitFor` и `waitUntil`, таймеров нет. Запускается только `bun run browser`.

const SECONDS = 30_000;
/** Причина закрытых ворот «Отправить» у нетронутой формы (`FORM_TEXTS.unchanged`). */
const UNCHANGED = 'Ничего не изменилось';
const tmp = useTempDir('example-web-widgets-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Форма «Править» в карточке (область справа). */
const EDIT = '.region-side form:has([data-focus-key="submit:edit"])';
/** Форма «Запланировать» в списке: на шаге кнопка «Дальше» или отправки. */
const PLAN =
  '.region-main form:has([data-focus-key="submit:plan"], [data-focus-key="next:plan"])';
const PRIORITY = (index: number) =>
  `${EDIT} input[name="priority"][value="${index}"]`;
const REASON = `${EDIT} textarea[name="reason"]`;
const ACCESS_CODE = `${EDIT} input[name="accessCode"]`;
/** Ворота «Отправить» формы «Править»: причина — `title` и `aria-disabled`. */
const EDIT_SUBMIT = `${EDIT} button[data-focus-key="submit:edit"]`;
/** Подпись «задано» у секрета: одинаково и до ввода, и после пересборки. */
const SECRET_STATE = `${EDIT} .secret-state`;
const ROWS = '.region-main .rows li';
const STEP_TEXT = `${PLAN} .step-text`;
const CHIPS = `${PLAN} .steps button.chip`;
const NEXT = `${PLAN} button[data-focus-key="next:plan"]`;
const SUBMIT = `${PLAN} button[data-focus-key="submit:plan"]`;
const PREV = `${PLAN} button[data-focus-key="prev:plan"]`;
const chip = (field: string) =>
  `${PLAN} button[data-focus-key="step:plan:${field}"]`;

/** Анна вошла, список загружен, отправки по WebSocket записываются. */
const started = async (): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor('.region-main button[data-focus-key="submit:create"]');
  await page.evaluate(RECORD_SENDS);
  return page;
};

/** Задача создана и открыта: форма «Править» в карточке («Дом»… — по умолчанию отмечена «Работа»). */
const onCard = async (): Promise<BrowserPage> => {
  const page = await started();
  await page.clickText('Создать задачу', '.region-main');
  await page.waitFor(ROWS);
  await page.clickText('Открыть', '.region-main');
  await page.waitFor(EDIT);
  await page.evaluate(RECORD_SENDS);
  return page;
};

/** Элемент флажка меток по номеру варианта: «Дом», «Работа», «Учёба», «Спорт» (выражение страницы). */
const boxes = (index: number) =>
  `document.querySelectorAll(${JSON.stringify(`${EDIT} input[name="labels"]`)})[${index}]`;

const checkedOf = (page: BrowserPage, index: number) =>
  page.evaluate<boolean>(`${boxes(index)}.checked`);

const stepIs = (text: string) =>
  `document.querySelector(${JSON.stringify(STEP_TEXT)})?.innerText === ${JSON.stringify(text)}`;

const exists = (selector: string) =>
  `document.querySelector(${JSON.stringify(selector)}) !== null`;

describe('флажки набора («Метки», предел 2)', () => {
  test(
    'третий флажок заблокирован с причиной, нажатие по нему не меняет отметку и ничего не шлёт, снятие выбранного разблокирует',
    async () => {
      const page = await onCard();
      const first = boxes(0);
      const third = boxes(2);
      expect(await checkedOf(page, 1)).toBe(true);

      await page.evaluate(`${first}.click()`);
      await page.waitUntil(`${third}.getAttribute('aria-disabled') === 'true'`);

      const title = await page.evaluate<string>(`${third}.title`);
      expect(title).not.toBe('');
      const describedBy = await page.evaluate<string>(
        `${third}.getAttribute('aria-describedby')`,
      );
      expect(
        await page.evaluate<string>(
          `document.getElementById(${JSON.stringify(describedBy)}).textContent`,
        ),
      ).toBe(title);
      const before = await sends(page);

      await page.evaluate(`${third}.click()`);

      expect(await checkedOf(page, 2)).toBe(false);
      expect(await sends(page)).toBe(before);
      expect(
        await page.evaluate<number>(
          `[...document.querySelectorAll(${JSON.stringify(`${EDIT} input[name="labels"]`)})].filter((item) => item.checked).length`,
        ),
      ).toBe(2);

      await page.evaluate(`${boxes(1)}.click()`);

      await page.waitUntil(`!${third}.hasAttribute('aria-disabled')`);
      expect(
        await page.evaluate<boolean>(`${third}.hasAttribute('title')`),
      ).toBe(false);
      expect(
        await page.evaluate<boolean>(
          `${third}.hasAttribute('aria-describedby')`,
        ),
      ).toBe(false);
    },
    SECONDS,
  );
});

describe('длинный текст («Почему срочно»)', () => {
  test(
    'поле появляется при «Высокий» и исчезает при смене; фокус на выборе сохраняется при пересборке',
    async () => {
      const page = await onCard();
      expect(await page.evaluate<boolean>(exists(REASON))).toBe(false);
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).focus()`,
      );

      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).click()`,
      );

      await page.waitFor(REASON);
      await page.waitUntil(
        focused(`${EDIT} [data-focus-key="field:edit:priority:2"]`),
      );

      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(1))}).focus()`,
      );
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(1))}).click()`,
      );

      await page.waitUntil(`!(${exists(REASON)})`);
      await page.waitUntil(
        focused(`${EDIT} [data-focus-key="field:edit:priority:1"]`),
      );
    },
    SECONDS,
  );

  test(
    'Enter — перенос строки: адрес и страница прежние, на провод ничего; счётчик «n / 500»',
    async () => {
      const page = await onCard();
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).click()`,
      );
      await page.waitFor(REASON);
      await page.evaluate(`window.__alive = 'да'`);
      const url = await page.url();
      const counter = `${EDIT} .field:has(textarea) .counter`;
      await page.evaluate(
        `document.querySelector(${JSON.stringify(REASON)}).focus()`,
      );
      await setValue(page, REASON, 'срочно');
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(counter)}).textContent === '6 / 500'`,
      );
      const before = await sends(page);

      await page.press('Enter');

      await page.waitUntil(
        `document.querySelector(${JSON.stringify(REASON)}).value === 'срочно\\n'`,
      );
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(counter)}).textContent === '7 / 500'`,
      );
      expect(await page.url()).toBe(url);
      expect(await page.evaluate<string>('window.__alive')).toBe('да');
      expect(await sends(page)).toBe(before);
      await page.waitUntil(focused(REASON));
    },
    SECONDS,
  );

  test(
    'ввод не теряет каретку: символ встаёт в середину, значение живого поля не перезаписывается',
    async () => {
      const page = await onCard();
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).click()`,
      );
      await page.waitFor(REASON);
      await page.evaluate(
        `document.querySelector(${JSON.stringify(REASON)}).focus()`,
      );
      await setValue(page, REASON, 'абвг');
      await page.evaluate(
        `document.querySelector(${JSON.stringify(REASON)}).setSelectionRange(2, 2)`,
      );

      await page.press('Space');

      await page.waitUntil(
        `document.querySelector(${JSON.stringify(REASON)}).value === 'аб вг'`,
      );
      expect(
        await page.evaluate<number>(
          `document.querySelector(${JSON.stringify(REASON)}).selectionStart`,
        ),
      ).toBe(3);
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(`${EDIT} .field:has(textarea) .counter`)}).textContent === '5 / 500'`,
      );
      await page.waitUntil(focused(REASON));
    },
    SECONDS,
  );
});

describe('секрет («Код доступа»)', () => {
  const SECRET = 'сезам-777';
  /** Секрет нигде в разметке: ни в HTML, ни в атрибутах, ни в значении поля. */
  const nowhereInDom = async (page: BrowserPage) => {
    expect(
      await page.evaluate<boolean>(
        `document.documentElement.outerHTML.includes(${JSON.stringify(SECRET)})`,
      ),
    ).toBe(false);
    expect(
      await page.evaluate<boolean>(
        `[...document.querySelectorAll('*')].some((element) => [...element.attributes].some((item) => item.value.includes(${JSON.stringify(SECRET)})))`,
      ),
    ).toBe(false);
    expect(
      await page.evaluate<boolean>(
        `document.querySelector(${JSON.stringify(ACCESS_CODE)}).hasAttribute('value')`,
      ),
    ).toBe(false);
    expect(
      await page.evaluate<boolean>(
        `document.querySelector(${JSON.stringify(ACCESS_CODE)}).value === ''`,
      ),
    ).toBe(true);
  };

  test(
    'password с new-password; введённое держит форма (ворота открыты) и после пересборки, в разметку и на провод не попадает',
    async () => {
      const page = await onCard();
      expect(await attr(page, ACCESS_CODE, 'type')).toBe('password');
      expect(await attr(page, ACCESS_CODE, 'autocomplete')).toBe(
        'new-password',
      );
      // Нетронутая форма: ворота закрыты причиной «Ничего не изменилось».
      expect(await attr(page, EDIT_SUBMIT, 'title')).toBe(UNCHANGED);
      expect(await attr(page, EDIT_SUBMIT, 'aria-disabled')).toBe('true');
      const stateBefore = await page.evaluate<string>(
        `document.querySelector(${JSON.stringify(SECRET_STATE)}).textContent`,
      );

      await page.evaluate(
        `document.querySelector(${JSON.stringify(ACCESS_CODE)}).focus()`,
      );
      await setValue(page, ACCESS_CODE, SECRET);

      // Единственное отличие от начальных значений — введённый секрет: ворота
      // открыты, значит ввод дошёл до формы, хотя значения в разметке нет.
      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(EDIT_SUBMIT)}).hasAttribute('aria-disabled')`,
      );
      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(EDIT_SUBMIT)}).hasAttribute('title')`,
        ),
      ).toBe(false);

      // Две пересборки формы (условное поле появляется и исчезает): ввод цел.
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).click()`,
      );
      await page.waitFor(REASON);
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(1))}).click()`,
      );
      await page.waitUntil(`!(${exists(REASON)})`);

      expect(await attr(page, ACCESS_CODE, 'type')).toBe('password');
      expect(await attr(page, ACCESS_CODE, 'autocomplete')).toBe(
        'new-password',
      );
      await nowhereInDom(page);
      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(SECRET_STATE)}).textContent`,
        ),
      ).toBe(stateBefore);
      // Секрет — по-прежнему единственное отличие: пересборка его не потеряла.
      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(EDIT_SUBMIT)}).hasAttribute('aria-disabled')`,
        ),
      ).toBe(false);

      const sent = await sends(page);
      await page.click(EDIT_SUBMIT);
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(EDIT_SUBMIT)}).getAttribute('title') === ${JSON.stringify(UNCHANGED)}`,
      );

      // Отправка дошла до сервера перечитыванием данных, а сам секрет на провод
      // не идёт: форма держит его в клиенте.
      const frames = await page.evaluate<string[]>(
        `window.__frames.slice(${sent})`,
      );
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.some((text) => text.includes(SECRET))).toBe(false);
      await nowhereInDom(page);
    },
    SECONDS,
  );

  test(
    'Enter в поле: адрес и страница прежние, нативной отправки нет',
    async () => {
      const page = await onCard();
      await page.evaluate(`window.__alive = 'да'`);
      const url = await page.url();
      const search = await page.evaluate<string>('location.search');
      await page.evaluate(
        `document.querySelector(${JSON.stringify(ACCESS_CODE)}).focus()`,
      );
      await setValue(page, ACCESS_CODE, 'сезам-777');
      await page.evaluate(
        `document.querySelector(${JSON.stringify(PRIORITY(2))}).click()`,
      );
      await page.waitFor(REASON);
      await page.evaluate(
        `document.querySelector(${JSON.stringify(ACCESS_CODE)}).focus()`,
      );

      await page.press('Enter');

      expect(await page.evaluate<string>('window.__alive')).toBe('да');
      expect(await page.url()).toBe(url);
      expect(await page.evaluate<string>('location.search')).toBe(search);
      expect(
        await page.evaluate<boolean>(
          `document.documentElement.outerHTML.includes('сезам-777')`,
        ),
      ).toBe(false);
    },
    SECONDS,
  );
});

describe('шаговый режим «Запланировать» (7 полей)', () => {
  test(
    'шаги и чипы, отказ «Дальше» с причиной, переход по чипу, «Назад», Enter, счёт «…/7» при «Высокий»',
    async () => {
      const page = await started();
      await page.waitFor(PLAN);
      expect(await page.text(STEP_TEXT)).toBe('Шаг 1/6');
      expect(
        await page.evaluate<string[]>(
          `[...document.querySelectorAll(${JSON.stringify(CHIPS)})].map((item) => item.title)`,
        ),
      ).toEqual([
        'Шаг 1/6: Название задачи',
        'Шаг 2/6: Приоритет',
        'Шаг 3/6: Метки',
        'Шаг 4/6: Срок',
        'Шаг 5/6: Трудоёмкость',
        'Шаг 6/6: Напомнить',
      ]);
      const sent = await sends(page);

      await page.click(NEXT);

      await page.waitUntil(
        `document.querySelector(${JSON.stringify(NEXT)}).getAttribute('aria-describedby') !== null`,
      );
      expect(await page.text(`${PLAN} .reason`)).toBe(
        'Заполни: Название задачи',
      );
      expect(await attr(page, NEXT, 'title')).toBe('Заполни: Название задачи');
      expect(await page.text(STEP_TEXT)).toBe('Шаг 1/6');
      expect(await sends(page)).toBe(sent);

      // Тронутое и очищенное поле: «Дальше» раскрывает его замечание (нетронутое ядро не раскрывает).
      const titleField = `${PLAN} input[name="title"]`;
      await setValue(page, titleField, 'х');
      await setValue(page, titleField, '');
      await page.click(NEXT);
      await page.waitUntil(
        `document.querySelectorAll(${JSON.stringify(`${PLAN} .field .issues li`)}).length > 0`,
      );
      expect(await page.text(STEP_TEXT)).toBe('Шаг 1/6');
      expect(await sends(page)).toBe(sent);

      await page.evaluate(
        `document.querySelector(${JSON.stringify(titleField)}).focus()`,
      );
      await setValue(page, titleField, 'Хлеб');
      await page.press('Enter');
      await page.waitUntil(stepIs('Шаг 2/6'));
      await page.waitUntil(
        focused(
          `${PLAN} [data-focus-key="field:plan:priority:1"], ${PLAN} [data-focus-key="field:plan:priority"]`,
        ),
      );

      await page.click(chip('dueOn'));
      await page.waitUntil(stepIs('Шаг 4/6'));
      await page.waitFor(`${PLAN} input[name="dueOn"]`);
      await page.click(PREV);
      await page.waitUntil(stepIs('Шаг 3/6'));
      expect(await attr(page, chip('labels'), 'aria-current')).toBe('step');

      await page.click(chip('priority'));
      await page.waitUntil(stepIs('Шаг 2/6'));
      await page.click(`${PLAN} input[name="priority"][value="2"]`);
      await page.waitUntil(stepIs('Шаг 2/7'));
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll(${JSON.stringify(CHIPS)}).length`,
        ),
      ).toBe(7);
      expect(await page.evaluate<boolean>(exists(chip('reason')))).toBe(true);

      await page.click(`${PLAN} input[name="priority"][value="1"]`);
      await page.waitUntil(stepIs('Шаг 2/6'));
      expect(await page.evaluate<boolean>(exists(chip('reason')))).toBe(false);
    },
    SECONDS,
  );

  test(
    'последний шаг: кнопка с подписью действия; с пустыми метками отправка закрыта причиной, ничего не шлёт и ведёт к «Метки»',
    async () => {
      const page = await started();
      await page.waitFor(PLAN);
      const titleField = `${PLAN} input[name="title"]`;
      await setValue(page, titleField, 'Хлеб');
      await page.click(chip('remindMe'));
      await page.waitUntil(stepIs('Шаг 6/6'));
      await page.waitFor(SUBMIT);
      expect(await page.text(SUBMIT)).toBe('Запланировать');
      expect(await attr(page, SUBMIT, 'aria-disabled')).toBe('true');
      expect(await attr(page, SUBMIT, 'title')).toBe('Заполни: Метки');
      const sent = await sends(page);

      await page.click(SUBMIT);

      // Закрытая отправка ведёт к первому полю с причиной — «Метки».
      await page.waitUntil(stepIs('Шаг 3/6'));
      expect(await sends(page)).toBe(sent);
    },
    SECONDS,
  );

  test(
    'форма целиком (шкала, радио, флажок): отправлена, requestId вызова один, задача в списке, форма новая',
    async () => {
      const page = await started();
      await page.waitFor(PLAN);
      await setValue(page, `${PLAN} input[name="title"]`, 'Хлеб');
      await page.click(chip('labels'));
      await page.waitFor(`${PLAN} input[name="labels"]`);
      await page.click(`${PLAN} input[name="labels"]`);
      await page.click(chip('effort'));
      await page.waitFor(`${PLAN} input[name="effort"][value="2"]`);
      await page.click(`${PLAN} input[name="effort"][value="2"]`);
      await page.click(chip('remindMe'));
      await page.waitFor(`${PLAN} input[name="remindMe"]`);
      await page.click(`${PLAN} input[name="remindMe"]`);
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(SUBMIT)}) !== null && !document.querySelector(${JSON.stringify(SUBMIT)}).hasAttribute('aria-disabled')`,
      );

      await page.click(SUBMIT);

      await page.waitUntil(
        `document.querySelectorAll(${JSON.stringify(ROWS)}).length === 1`,
      );
      expect(await requestIdsOf(page, 'createTask')).toHaveLength(1);
      expect(await page.text(ROWS)).toContain('Хлеб');
      await page.waitUntil(stepIs('Шаг 1/6'));
    },
    SECONDS,
  );
});
