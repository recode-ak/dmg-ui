import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import { attr } from './example-web.probes';

// Кнопка-ссылка на странице в настоящем Chrome (D-UI-142, D-UI-168):
// двухчеловеческий путь Г1–Г2 чеклиста — Борис создаёт задачу и назначает её
// Анне, Анна открывает карточку исполнителя и видит на ней `<a>` «Страница
// пользователя» — действие-ссылку `page` из Def карточки (подпись из Def,
// адрес из данных вида). Уведомление «назначена задача» приходит во входящие
// открытой вкладки Анны с `<a>` «Открыть задачу» — действием-ссылкой
// `details` уведомления. Адрес прошёл `ExternalUrl`, у элемента —
// `rel="noopener noreferrer"` и `target="_blank"`. Два человека — два Chrome:
// cookie входа у браузера общая для вкладок. Запускается только
// `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-link-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Cookie Анны: uuid из `telegram-people` — тот же, что в данных примера. */
const ANNA = '00000000-0000-4000-8000-000000000001';
const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const ASSIGNEE = '.region-side select[name="assigneeId"]';
const LINK = 'a[href^="https://example.org/users/"]';
const NOTE_LINK = '.inbox-items a[href^="https://example.org/tasks/"]';
const NOT_BUSY = `document.querySelector('.region-side').getAttribute('aria-busy') === 'false'`;

/** Своё окно Chrome и вход человеком `key`: cookie входа у браузера общая для вкладок. */
const started = async (
  fixture: ExampleWebFixture,
  key: string,
): Promise<BrowserPage> => {
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, key);
  await page.waitFor(CREATE_SUBMIT);
  return page;
};

/** Борис: задача создана, карточка открыта, исполнитель — Анна. */
const assignedToAnna = async (page: BrowserPage): Promise<void> => {
  await page.clickText('Создать задачу', '.region-main');
  await page.waitFor('.region-main .rows li');
  await page.clickText('Открыть', '.region-main');
  await page.waitFor('.region-side .card-head');
  await page.evaluate(`(() => {
    const select = document.querySelector(${JSON.stringify(ASSIGNEE)});
    select.value = [...select.options].find((option) => option.text === 'Анна').value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await page.clickText('Назначить', '.region-side');
  await page.waitUntil(
    `document.querySelector(${JSON.stringify(ASSIGNEE)}).value === '' && ${NOT_BUSY}`,
  );
};

describe('карточка исполнителя — кнопка-ссылка', () => {
  test(
    'Анна открывает карточку исполнителя: <a> на страницу пользователя с rel и target',
    async () => {
      const fixture = await ExampleWebFixture.start(tmp().path);
      stops.push(() => fixture.stop());

      const boris = await started(fixture, 'boris');
      await assignedToAnna(boris);

      const anna = await started(fixture, 'anna');
      await anna.click('a[href="/assigned"]');
      await anna.waitUntil(
        `document.querySelector('.region-main .rows')?.innerText.includes('Новая задача') === true`,
      );
      await anna.clickText('Карточка исполнителя', '.region-main');
      await anna.waitFor(LINK);

      expect(await attr(anna, LINK, 'href')).toBe(
        `https://example.org/users/${ANNA}`,
      );
      expect(await attr(anna, LINK, 'rel')).toBe('noopener noreferrer');
      expect(await attr(anna, LINK, 'target')).toBe('_blank');
      expect(await anna.text(LINK)).toBe('Страница пользователя');
    },
    SECONDS,
  );

  test(
    'уведомление «назначена задача» во входящих Анны: <a> «Открыть задачу» с rel и target',
    async () => {
      const fixture = await ExampleWebFixture.start(tmp().path);
      stops.push(() => fixture.stop());

      const anna = await started(fixture, 'anna');
      const boris = await started(fixture, 'boris');
      await assignedToAnna(boris);
      await anna.waitFor(NOTE_LINK);

      expect(await attr(anna, NOTE_LINK, 'rel')).toBe('noopener noreferrer');
      expect(await attr(anna, NOTE_LINK, 'target')).toBe('_blank');
      expect(await anna.text(NOTE_LINK)).toBe('Открыть задачу');
    },
    SECONDS,
  );
});
