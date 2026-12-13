import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import { attr, setValue } from './example-web.probes';

// Разделы других модулей в «Моём профиле» в настоящем Chrome (трек 17):
// Анна создаёт задачу, из меню открывает профиль — в нём раздел модуля задач
// (строки показа, кнопка и форма его вариантов с подписями из Def вклада) и
// раздел учётной записи со ссылкой на её страницу и переходом на карточку.
// «Добавить задачу» — ввод названия, заметка области, в разделе две задачи;
// «Выполнить все» — подтверждение, заметка с числом выполненных, раздел
// задач уходит: дела больше нет. «👤 Карточка» — карточка пользователя.
// Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-profile-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Uuid Анны из `example-people` — тот же, что в данных примера. */
const ANNA = '00000000-0000-4000-8000-000000000001';
const TASKS = 'section.plug[data-plug="tasksSection"]';
const ACCOUNT = 'section.plug[data-plug="accountSection"]';
const ACCOUNT_LINK = `${ACCOUNT} a.link`;
const ADD_TITLE = `${TASKS} input[name="title"]`;
const ADD_SUBMIT = `${TASKS} button[data-focus-key="submit:tasksSection.add"]`;

/** Условие «на странице есть заметка `text`». */
const noted = (text: string) =>
  `[...document.querySelectorAll('.note')].some((note) => note.textContent === ${JSON.stringify(text)})`;

/** Анна вошла, создала задачу и открыла из меню «Мой профиль». */
const profileOpened = async (): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor('.region-main button[data-focus-key="submit:create"]');
  await page.clickText('Создать задачу', '.region-main');
  await page.waitFor('.region-main .rows li');
  await page.click('a[href="/menu"]');
  await page.waitUntil(
    `document.querySelector('.region-main')?.innerText.includes('Начать работу') === true`,
  );
  await page.clickText('Мой профиль', '.region-main');
  await page.waitFor(TASKS);
  return page;
};

describe('«Мой профиль» — разделы других модулей', () => {
  test(
    'раздел задач: строки, кнопка и форма вариантов; «Добавить задачу» — заметка; «Выполнить все» — подтверждение и заметка; раздел учётной записи со ссылкой',
    async () => {
      const page = await profileOpened();

      expect(await page.text(TASKS)).toContain('📋 Мои задачи');
      expect(await page.text(TASKS)).toContain('Открытых задач: 1');
      expect(await page.text(TASKS)).toContain(
        '✅ Выполнить все — отметит выполненными открытые задачи: 1',
      );
      expect(await page.text(TASKS)).toContain(
        '➕ Добавить задачу — добавит задачу в твой список',
      );
      expect(
        await page.evaluate(
          `document.querySelector(${JSON.stringify(ADD_TITLE)}) !== null`,
        ),
      ).toBe(true);
      expect(await page.text(`${TASKS} .actions`)).toContain(
        '✅ Выполнить все',
      );
      expect(await page.text(ACCOUNT)).toContain('👤 Учётная запись');
      expect(await attr(page, ACCOUNT_LINK, 'href')).toBe(
        `https://example.org/users/${ANNA}`,
      );
      expect(await page.text(ACCOUNT_LINK)).toBe('🔗 Страница');

      await setValue(page, ADD_TITLE, 'Чай');
      await page.click(ADD_SUBMIT);
      await page.waitUntil(noted('✅ Задача добавлена'));
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(TASKS)})?.innerText.includes('Открытых задач: 2') === true`,
      );

      await page.clickText('✅ Выполнить все', TASKS);
      await page.waitFor('.confirm');
      await page.clickText('Подтвердить', '.confirm');

      await page.waitUntil(noted('✅ Выполнено задач: 2'));
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(TASKS)}) === null`,
      );
      expect(
        await page.evaluate(
          `document.querySelector(${JSON.stringify(ACCOUNT)}) !== null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    '«👤 Карточка» раздела учётной записи — карточка пользователя',
    async () => {
      const page = await profileOpened();

      await page.clickText('👤 Карточка', ACCOUNT);

      // Профиль открыт в соседней области; карточка — в основной, на месте
      // меню (раскладка примера), профиль остаётся рядом.
      await page.waitUntil(
        `document.querySelector('.region-main')?.innerText.includes('Страница пользователя') === true`,
      );
      expect(await page.text('.region-main .region-head')).toContain(
        'Пользователь',
      );
      expect(await page.text('.region-side')).toContain('Мой профиль');
    },
    SECONDS,
  );
});
