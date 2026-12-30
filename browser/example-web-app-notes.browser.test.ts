import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { EXAMPLE_PEOPLE } from '../packages/example/src/runners/web/common/example-people.const';
import { Browser } from './browser';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, shown, unfoldNew } from './example-web-app.probes';
import { notesAnna } from './example-web-app-notes.probes';

// Уведомление на открытой странице: настоящая доставка сервером от Анны к
// Борису, строка поверх страницы на телефоне.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-notes-');
const stops: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const FORM = `${region('main')} form[data-form="create"]`;
const DEAL = `${region('main')} .app-deal .dmg-go`;
const TOP = `document.querySelector('${DEAL}').getBoundingClientRect().top`;

describe('web-приложение: уведомление видно на странице', () => {
  test(
    'строка не двигает страницу и не берёт фокус; из списка — на экран',
    async () => {
      const fixture = await ExampleWebAppFixture.start(tmp().path);
      stops.push(() => fixture.stop());
      const browser = await Browser.launch();
      stops.push(() => browser.close());
      const page = await browser.newPage();
      await fixture.open(page, '/', 'boris');
      await page.view({ width: 360, height: 740, theme: 'light' });
      await unfoldNew(page);
      await page.waitFor(`${FORM} input[name="title"]`);
      await page.evaluate(`(() => {
        const input = document.querySelector('${FORM} input[name="title"]');
        input.value = 'Своё дело';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('${FORM} button[type="submit"]').click();
      })()`);
      await page.waitFor(DEAL);
      await unfoldNew(page);
      await page.evaluate(`(() => {
        const input = document.querySelector('${FORM} input[name="title"]');
        input.focus();
        input.value = 'набранное';
        window.typing = input;
      })()`);
      const top = await page.evaluate<number>(TOP);

      const anna = await notesAnna(fixture.origin);
      stops.push(() => anna.close());
      const boris = EXAMPLE_PEOPLE[1]?.uuid ?? '';
      await anna.assign('Хлеб', boris);
      await anna.assign('Молоко', boris);

      await page.waitUntil(
        `document.querySelector('.app-note-rest')?.textContent === 'ещё 1'`,
      );
      expect(await page.text('.app-note-text')).toContain('Хлеб');
      expect(await page.evaluate<number>(TOP)).toBe(top);
      expect(
        await page.evaluate<boolean>(
          `document.activeElement === window.typing && window.typing.value === 'набранное'`,
        ),
      ).toBe(true);

      // Крупный текст: «ещё 1» уходит под слова, а не сжимает их до буквы.
      await page.evaluate(
        `void (document.documentElement.style.fontSize = '200%')`,
      );
      expect(
        await page.evaluate<number>(
          `document.querySelector('.app-note-text').clientWidth`,
        ),
      ).toBeGreaterThan(150);
      await page.evaluate(
        `void (document.documentElement.style.fontSize = '')`,
      );

      await page.click('[data-note="more"]');
      await page.clickText('Назначенные мне', '.app-note-list li:first-child');

      await page.waitFor(shown('side', 'assignedTasks'));
      await page.waitUntil(
        `document.activeElement?.matches('${region('side')} h1')`,
      );
      expect(await page.text('.app-note-text')).toContain('Молоко');
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('.app-note-more .app-note-rest, .app-note-list').length`,
        ),
      ).toBe(0);
    },
    SECONDS,
  );
});
