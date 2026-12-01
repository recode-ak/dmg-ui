import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import { attr, RECORD_SENDS, sends, setValue } from './example-web.probes';

// Отключённое действие и неготовая форма на странице в настоящем Chrome:
// причина — подсказкой (`title`) и скрытым со страницы текстом для
// скринридера (D-UI-115), `aria-disabled` вместо нативного `disabled`,
// доступность с клавиатуры и скринридеру (дерево доступности), нажатие ничего
// не отправляет. Кнопка формы следует готовности ядра формы: пока поле не
// заполнено — «Заполни: …», поле при этом вводимо.
// Ожидание — `waitFor` и `waitUntil`, таймеров нет. Наведение проверить нечем:
// проверяется атрибут `title`. Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-disabled-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const COMPLETE_ALL =
  '.region-main button[data-focus-key="action:completeSelected"]';
const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const JUMP_SUBMIT = '.region-main button[data-focus-key="submit:jumpTo"]';
// Поле названия — из формы «Создать задачу»: в области есть и «Запланировать»
// с тем же именем поля (`data-focus-key` кнопки отправки называет форму).
const CREATE_FORM = '.region-main form:has([data-focus-key="submit:create"])';
const TITLE = `${CREATE_FORM} input[name="title"]`;
const PART = '.region-main input[name="part"]';
/** Начало причины неготовой формы («Заполни: Поле»): текст ядра формы, как его видит человек. */
const REQUIRED = 'Заполни';
const PART_REASON = `${REQUIRED}: Часть`;
const SELECT_REASON = 'Отметь открытые задачи';
const LIMIT_REASON = 'Слишком много открытых задач';

/** Анна вошла, список «Мои задачи» загружен: форма «Создать задачу» на странице. */
const started = async (): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor(CREATE_SUBMIT);
  return page;
};

/** Создаёт `count` открытых задач кнопкой «Создать задачу»; видимых строк не больше двух (страница списка). */
const createTasks = async (page: BrowserPage, count: number) => {
  for (let made = 1; made <= count; made += 1) {
    await page.clickText('Создать задачу', '.region-main');
    if (made <= 2) {
      await page.waitUntil(
        `document.querySelectorAll('.region-main .rows li').length === ${made}`,
      );
    }
  }
};

describe('кнопка действия с причиной на странице', () => {
  test(
    'пустой список: «Выполнить выбранные» — aria-disabled, без disabled, title — причина, текст по aria-describedby — причина и не виден на странице',
    async () => {
      const page = await started();

      expect(await attr(page, COMPLETE_ALL, 'aria-disabled')).toBe('true');
      expect(await attr(page, COMPLETE_ALL, 'disabled')).toBeNull();
      expect(await attr(page, COMPLETE_ALL, 'title')).toBe(SELECT_REASON);
      const reason = await page.evaluate<{
        hidden: boolean;
        text: string;
      }>(`(() => {
        const button = document.querySelector(${JSON.stringify(COMPLETE_ALL)});
        const note = document.getElementById(button.getAttribute('aria-describedby'));
        const box = note.getBoundingClientRect();
        return { hidden: box.width <= 1 && box.height <= 1, text: note.textContent };
      })()`);
      expect(reason).toEqual({ hidden: true, text: SELECT_REASON });
    },
    SECONDS,
  );

  test(
    'дерево доступности: роль button, имя «Выполнить выбранные», описание — причина, disabled и focusable',
    async () => {
      const page = await started();

      const node = await page.accessibility(COMPLETE_ALL);

      expect(node).toEqual({
        role: 'button',
        name: 'Выполнить выбранные',
        description: SELECT_REASON,
        disabled: true,
        focusable: true,
      });
    },
    SECONDS,
  );

  test(
    'Enter и пробел на кнопке с причиной: ничего не отправлено, подтверждения нет',
    async () => {
      const page = await started();
      await page.evaluate(RECORD_SENDS);
      // Нативный disabled Tab пропускает: не дошёл — `tabTo` бросит.
      await page.tabTo(COMPLETE_ALL);
      const before = await sends(page);

      await page.press('Enter');
      await page.press('Space');

      expect(await sends(page)).toBe(before);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('.region-main .confirm') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'каждая кнопка с aria-disabled в основной области имеет непустое описание',
    async () => {
      const page = await started();
      const keys = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.region-main button[aria-disabled="true"]')].map((button) => button.dataset.focusKey)`,
      );

      const descriptions: { key: string; description: string }[] = [];
      for (const key of keys) {
        const node = await page.accessibility(
          `.region-main button[data-focus-key="${key}"]`,
        );
        descriptions.push({ key, description: node.description });
      }

      expect(keys).toEqual(
        expect.arrayContaining([
          'action:completeSelected',
          'action:next',
          'action:prev',
        ]),
      );
      for (const item of descriptions) {
        expect(item.description).not.toBe('');
      }
    },
    SECONDS,
  );

  test(
    'после отметки строки «Выполнить выбранные» без aria-disabled, title и aria-describedby, причина исчезла, Tab достигает',
    async () => {
      const page = await started();
      await createTasks(page, 1);
      const reasonId = await attr(page, COMPLETE_ALL, 'aria-describedby');

      await page.click('.region-main .rows input[type="checkbox"]');
      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(COMPLETE_ALL)}).hasAttribute('aria-disabled')`,
      );

      expect(reasonId).not.toBeNull();
      expect(await attr(page, COMPLETE_ALL, 'title')).toBeNull();
      expect(await attr(page, COMPLETE_ALL, 'aria-describedby')).toBeNull();
      expect(
        await page.evaluate<boolean>(
          `document.getElementById(${JSON.stringify(reasonId)}) === null`,
        ),
      ).toBe(true);
      expect((await page.accessibility(COMPLETE_ALL)).disabled).toBe(false);
      await page.tabTo(COMPLETE_ALL);
    },
    SECONDS,
  );
});

describe('форма при пределе открытых задач на странице', () => {
  /** Три открытые задачи: форма «Создать задачу» отключена пределом. */
  const limited = async (): Promise<BrowserPage> => {
    const page = await started();
    await createTasks(page, 3);
    await page.waitUntil(
      `document.querySelector(${JSON.stringify(CREATE_SUBMIT)}).getAttribute('aria-disabled') === 'true'`,
    );
    return page;
  };

  test(
    'кнопка отправки: описание — причина «Слишком много открытых задач»; поле названия нативно disabled',
    async () => {
      const page = await limited();

      const node = await page.accessibility(CREATE_SUBMIT);

      expect(node).toMatchObject({
        role: 'button',
        name: 'Создать задачу',
        description: LIMIT_REASON,
        disabled: true,
        focusable: true,
      });
      expect(await attr(page, CREATE_SUBMIT, 'disabled')).toBeNull();
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('.region-main input[name="title"]').disabled`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'Tab доходит до кнопки отправки, Enter — отправок нет, форма не ушла',
    async () => {
      const page = await limited();
      await page.evaluate(RECORD_SENDS);
      await page.tabTo(CREATE_SUBMIT);
      const before = await sends(page);

      await page.press('Enter');

      expect(await sends(page)).toBe(before);
    },
    SECONDS,
  );
});

describe('форма, не готовая к отправке, на странице', () => {
  test(
    '«К части» без числа: aria-disabled, без disabled, title и текст по aria-describedby — «Заполни: Часть»; поле «Часть» вводимо',
    async () => {
      const page = await started();

      expect(await attr(page, JUMP_SUBMIT, 'aria-disabled')).toBe('true');
      expect(await attr(page, JUMP_SUBMIT, 'disabled')).toBeNull();
      expect(await attr(page, JUMP_SUBMIT, 'title')).toBe(PART_REASON);
      const reason = await page.evaluate<{
        hidden: boolean;
        text: string;
      }>(`(() => {
        const button = document.querySelector(${JSON.stringify(JUMP_SUBMIT)});
        const note = document.getElementById(button.getAttribute('aria-describedby'));
        const box = note.getBoundingClientRect();
        return { hidden: box.width <= 1 && box.height <= 1, text: note.textContent };
      })()`);
      expect(reason).toEqual({ hidden: true, text: PART_REASON });
      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(PART)}).disabled`,
        ),
      ).toBe(false);
    },
    SECONDS,
  );

  test(
    'дерево доступности: роль button, имя «К части», описание — причина, disabled и focusable',
    async () => {
      const page = await started();

      const node = await page.accessibility(JUMP_SUBMIT);

      expect(node).toEqual({
        role: 'button',
        name: 'К части',
        description: PART_REASON,
        disabled: true,
        focusable: true,
      });
    },
    SECONDS,
  );

  test(
    'ввод числа снимает отключение: aria-disabled, title и aria-describedby исчезли, причины на странице нет',
    async () => {
      const page = await started();
      const reasonId = await attr(page, JUMP_SUBMIT, 'aria-describedby');

      await setValue(page, PART, '2');

      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(JUMP_SUBMIT)}).hasAttribute('aria-disabled')`,
      );
      expect(reasonId).not.toBeNull();
      expect(await attr(page, JUMP_SUBMIT, 'title')).toBeNull();
      expect(await attr(page, JUMP_SUBMIT, 'aria-describedby')).toBeNull();
      expect(
        await page.evaluate<boolean>(
          `document.getElementById(${JSON.stringify(reasonId)}) === null`,
        ),
      ).toBe(true);
      expect((await page.accessibility(JUMP_SUBMIT)).disabled).toBe(false);
      await page.tabTo(JUMP_SUBMIT);
    },
    SECONDS,
  );

  test(
    'очистили «Название»: кнопка «Создать задачу» неготова сразу, до выхода из поля, а замечания у поля ещё нет; введённое в «Часть» цело',
    async () => {
      const page = await started();
      await setValue(page, PART, '5');

      await setValue(page, TITLE, '');

      await page.waitUntil(
        `document.querySelector(${JSON.stringify(CREATE_SUBMIT)}).getAttribute('aria-disabled') === 'true'`,
      );
      expect(await attr(page, CREATE_SUBMIT, 'title')).toBe(
        `${REQUIRED}: Название задачи`,
      );
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll(${JSON.stringify(TITLE)}).length`,
        ),
      ).toBe(1);
      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(PART)}).value`,
        ),
      ).toBe('5');
    },
    SECONDS,
  );

  test(
    'Enter и пробел на неготовой кнопке: на провод ничего, замечание у поля раскрыто',
    async () => {
      const page = await started();
      await page.evaluate(RECORD_SENDS);
      await page.tabTo(JUMP_SUBMIT);
      const before = await sends(page);

      await page.press('Enter');
      await page.press('Space');

      expect(await sends(page)).toBe(before);
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(PART)}).closest('.field').innerText.includes(${JSON.stringify(PART_REASON)})`,
      );
    },
    SECONDS,
  );
});
