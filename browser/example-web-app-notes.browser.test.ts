import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, shown, unfoldNew } from './example-web-app.probes';
import { BORIS, notesAnna } from './example-web-app-notes.probes';

// Уведомление на открытой странице: настоящая доставка сервером от Анны к
// Борису, строка поверх страницы на телефоне.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-notes-');
const stops: Array<() => Promise<void> | void> = [];
let browser: Browser;

beforeAll(async () => {
  browser = await Browser.launch();
});

afterAll(() => browser.close());

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const FORM = `${region('main')} form[data-form="create"]`;
const DEAL = `${region('main')} .app-deal .dmg-go`;
const TOP = `document.querySelector('${DEAL}').getBoundingClientRect().top`;
const LIST = `document.querySelector('.app-note-list')`;
const MORE = `document.querySelector('[data-note="more"]')`;
/** Что под серединой имени человека: сама кнопка или строка поверх неё. */
const AT_NAME = `(() => {
  const name = document.querySelector('.app-me > summary');
  const box = name.getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return name.contains(top) ? 'имя' : top.closest('.app-note') ? 'строка' : top.outerHTML.slice(0, 60);
})()`;

/** У Бориса открыта страница на телефоне, Анна соединена. */
const opened = async () => {
  const fixture = await ExampleWebAppFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const page = await browser.newPage();
  await fixture.open(page, '/', 'boris');
  await page.view({ width: 360, height: 740, theme: 'light' });
  await page.waitFor(`${region('main')} h1`);
  const anna = await notesAnna(fixture.origin);
  stops.push(() => anna.close());
  return { fixture, page, anna };
};

/** Пришло `count` уведомлений. */
const arrived = (page: BrowserPage, count: number) =>
  page.waitUntil(
    count === 1
      ? `document.querySelector('.app-note')`
      : `document.querySelector('.app-note-rest')?.textContent === 'ещё ${count - 1}'`,
  );

describe('web-приложение: уведомление видно на странице', () => {
  test(
    'строка не двигает страницу и не берёт фокус; из списка — на экран',
    async () => {
      const { page, anna } = await opened();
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

      await anna.assign('Хлеб', BORIS);
      await anna.assign('Молоко', BORIS);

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
      await page.clickText('Поручения', '.app-note-list li:first-child');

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

  test(
    '«Скрыть» внизу длинной страницы её не прокручивает',
    async () => {
      const { page, anna } = await opened();
      await page.view({ width: 360, height: 420, theme: 'light' });
      await anna.assign('Хлеб', BORIS);
      await arrived(page, 1);
      await page.evaluate('void scrollTo(0, document.body.scrollHeight)');
      const before = await page.evaluate<number>('scrollY');
      expect(before).toBeGreaterThan(50);

      await page.click('[data-note="hide"]');
      await page.waitUntil(`document.activeElement?.matches('h1')`);

      expect(await page.evaluate<number>('scrollY')).toBe(before);
    },
    SECONDS,
  );

  test(
    'фокус ушёл из списка — список свёрнут; «Скрыть» в нём его не сворачивает; Escape — сворачивает и возвращает фокус',
    async () => {
      const { page, anna } = await opened();
      await page.keepWindowFocus();
      await anna.assign('Хлеб', BORIS);
      await anna.assign('Молоко', BORIS);
      await arrived(page, 2);
      const unfold = async () => {
        await page.evaluate(`${MORE}.focus()`);
        await page.press('Enter');
        await page.waitFor('.app-note-list');
      };
      const tabOut = async (modifiers: readonly 'Shift'[]) => {
        for (let step = 0; step < 12; step += 1) {
          await page.press('Tab', modifiers);
          const inside = await page.evaluate<boolean>(
            `document.querySelector('.app-note').contains(document.activeElement)`,
          );
          if (!inside) break;
        }
        await page.waitUntil(`!${LIST}`);
      };

      await unfold();
      await tabOut([]);
      await unfold();
      await tabOut(['Shift']);

      await unfold();
      // Фокус внутри списка: вернуть его на строку — дело Escape.
      await page.tabTo('.app-note-list li .app-note-hide');
      await page.press('Escape');
      await page.waitUntil(`!${LIST} && document.activeElement === ${MORE}`);

      await unfold();
      await page.tabTo('.app-note-list li .app-note-hide');
      await page.press('Enter');
      await page.waitUntil(
        `document.querySelectorAll('.app-note-list li').length === 1`,
      );
      expect(await page.evaluate<boolean>(`Boolean(${LIST})`)).toBe(true);
    },
    SECONDS,
  );

  test(
    'фокус клавиатуры в шапке виден поверх строки; без него строка лежит на шапке',
    async () => {
      const { page, anna } = await opened();
      await page.keepWindowFocus();
      await anna.assign('Хлеб', BORIS);
      await arrived(page, 1);
      expect(await page.evaluate<string>(AT_NAME)).toBe('строка');

      await page.evaluate(`${MORE}.focus()`);
      await page.press('Tab', ['Shift']);
      await page.waitUntil(
        `document.activeElement?.matches('.app-me > summary')`,
      );

      expect(await page.evaluate<string>(AT_NAME)).toBe('имя');
    },
    SECONDS,
  );

  test(
    'запись списка на телефоне: крестик в строке подписи, ссылки ниже; крупный текст подпись не теряет',
    async () => {
      const { page, anna } = await opened();
      await anna.assign('Хлеб', BORIS);
      await arrived(page, 1);
      const middle = (selector: string) =>
        page.evaluate<number>(
          `(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return b.x + b.width / 2; })()`,
        );
      const line = await middle('.app-note-line > .app-note-hide');
      await page.click('[data-note="more"]');
      await page.waitFor('.app-note-list');
      const inside = async () => {
        const [right, over] = await page.evaluate<[number, number]>(`(() => {
          const cross = document.querySelector('.app-note-list .app-note-hide');
          const list = ${LIST};
          return [cross.getBoundingClientRect().right - document.documentElement.clientWidth, list.scrollWidth - list.clientWidth];
        })()`);
        expect(right).toBeLessThanOrEqual(0);
        expect(over).toBeLessThanOrEqual(0);
      };
      await inside();
      expect(
        Math.abs((await middle('.app-note-list .app-note-hide')) - line),
      ).toBeLessThanOrEqual(1);
      const boxes = () =>
        page.evaluate<Record<string, number>>(`(() => {
          const row = document.querySelector('.app-note-list li');
          const of = (selector) => row.querySelector(selector).getBoundingClientRect();
          const head = parseFloat(getComputedStyle(row.querySelector('p')).paddingRight);
          const label = of('p'), cross = of('.app-note-hide'), link = of('.app-acts .dmg-alt:not(.app-note-hide)');
          return { labelTop: label.top, labelRight: label.right - head, crossTop: cross.top, crossLeft: cross.left, crossBottom: cross.bottom, crossWidth: cross.width, crossHeight: cross.height, linkTop: link.top, labelWidth: label.width - head };
        })()`);

      const box = await boxes();
      expect(Math.abs(box.crossTop! - box.labelTop!)).toBeLessThan(16);
      expect([box.crossWidth, box.crossHeight]).toEqual([44, 44]);
      expect(box.linkTop).toBeGreaterThanOrEqual(box.crossBottom! - 1);
      await page.evaluate(
        `void (document.documentElement.style.fontSize = '200%')`,
      );
      const big = await boxes();
      expect(big.labelRight).toBeLessThanOrEqual(big.crossLeft! + 1);
      expect(big.labelWidth).toBeGreaterThan(150);
      await inside();
    },
    SECONDS,
  );

  test(
    'два одинаковых объявляются оба; снятие прежней записи новую не повторяет',
    async () => {
      const { page, anna } = await opened();
      await page.evaluate(`(() => {
        window.said = [];
        new MutationObserver((changes) => {
          for (const change of changes)
            for (const node of change.addedNodes)
              if (node.nodeType === 1 && node.textContent !== '') window.said.push(node.textContent);
        }).observe(document.querySelector('.app-said'), { childList: true });
      })()`);
      await anna.assign('Хлеб', BORIS);
      await anna.assign('Хлеб', BORIS);
      await arrived(page, 2);
      await anna.assign('Молоко', BORIS);
      await arrived(page, 3);
      const said = () => page.evaluate<string[]>('window.said');
      const bread = 'Тебе назначена задача. Хлеб';
      const all = [bread, bread, 'Тебе назначена задача. Молоко'];

      expect(await said()).toEqual(all);
      // Снята старая — новое то же; снято новое — прежнее не повторяют.
      await page.click('[data-note="hide"]');
      await arrived(page, 2);
      await page.click('[data-note="more"]');
      await page.click('.app-note-list li:last-child .app-note-hide');
      await page.waitUntil(
        `document.querySelectorAll('.app-note-list li').length === 1`,
      );
      expect(await said()).toEqual(all);
    },
    SECONDS,
  );

  test(
    '«Открыть» без связи: фокус сразу на заголовке области, не на body',
    async () => {
      const { fixture, page, anna } = await opened();
      await anna.assign('Хлеб', BORIS);
      await arrived(page, 1);
      await fixture.halt();
      await page.waitFor('[data-notice="offline"]');

      await page.click('[data-note="more"]');
      await page.clickText('Поручения', '.app-note-list');

      await page.waitUntil(`document.activeElement?.matches('h1')`, 2000);
      expect(
        await page.evaluate<string>(
          'document.activeElement.parentElement.innerText',
        ),
      ).toContain('Откроется, когда она появится');
    },
    SECONDS,
  );
});
