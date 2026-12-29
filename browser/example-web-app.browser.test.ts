import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import {
  failure,
  follow,
  RETRY,
  region,
  scripts,
  shown,
} from './example-web-app.probes';

// Web-приложение в настоящем Chrome: разделы на Svelte, React и без
// фреймворка на одной странице, сломанный раздел не трогает остальные.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (files?: Readonly<Record<string, string>>) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, files);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  return { fixture, browser, page: await browser.newPage() };
};

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;

const TODO_LINES = join(
  import.meta.dir,
  '../packages/example/src/frontend/todo/web-app/todo-lines.ts',
);

/** Вид задач, бросающий на задаче с названием `title`. */
const breakingOn = async (title: string) => ({
  [TODO_LINES]: `${(await Bun.file(TODO_LINES).text()).replaceAll('tasks.map(', 'tasks.map(spoil).map(')}
function spoil<T extends { title: string }>(task: T): T {
  if (task.title === ${JSON.stringify(title)}) throw new Error('бросок вида');
  return task;
}
`,
});

/** Есть ли в основной области строка с названием задачи. */
const listed = (title: string) =>
  `[...document.querySelectorAll('${region('main')} section p')].some((line) => line.textContent.includes(${JSON.stringify(title)}))`;

describe('web-приложение в Chrome', () => {
  test(
    'задачи и человек рядом; кусок users приезжает после открытия',
    async () => {
      const { fixture, page } = await started();
      const users = fixture.chunkOf('frontend/users/web-app/index.ts');
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      expect(await scripts(page)).not.toContain(users);
      await page.evaluate(`(() => {
        window.seen = [];
        new MutationObserver(() => {
          const place = document.querySelector('${region('side')} [data-module-status]');
          window.seen.push(place?.getAttribute('data-module-status'));
        }).observe(document.querySelector('${region('side')}'), { subtree: true, attributes: true, childList: true });
      })()`);

      await follow(page, '/user');

      await page.waitFor(shown('side', 'userCard'));
      await page.waitFor(shown('main', 'taskList'));
      expect(await scripts(page)).toContain(users);
      expect(await page.evaluate<string[]>('window.seen')).toContain('loading');

      await page.click(`${region('side')} button[data-close]`);

      await page.waitUntil(
        `document.querySelector('${region('side')} [data-module-status="empty"]') !== null && document.querySelector('${region('side')} section') === null`,
      );
    },
    SECONDS,
  );

  test(
    'задача создана формой; обновление данных не теряет текст и фокус',
    async () => {
      const { fixture, browser, page } = await started();
      await fixture.open(page);
      await page.waitFor(TITLE);
      await setValue(page, TITLE, 'Первая из формы');
      await page.click(SEND);
      await page.waitUntil(listed('Первая из формы'));

      await page.waitFor(TITLE);
      await page.evaluate(`document.querySelector('${TITLE}').focus()`);
      await setValue(page, TITLE, 'Набираю');
      await page.evaluate(`(() => {
        document.querySelector('${TITLE}').mark = 'тот же';
      })()`);

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(TITLE);
      await setValue(other, TITLE, 'Из соседней вкладки');
      await other.click(SEND);

      await page.waitUntil(listed('Из соседней вкладки'));
      expect(
        await page.evaluate<unknown[]>(`(() => {
          const input = document.querySelector('${TITLE}');
          return [input.value, input.mark, document.activeElement === input];
        })()`),
      ).toEqual(['Набираю', 'тот же', true]);
    },
    SECONDS,
  );

  test(
    'вид упал при показе: меню и соседняя область работают, «Повторить» показывает',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await follow(page, '/user');
      await page.waitFor(shown('side', 'userCard'));

      await follow(page, '/faulty');

      await page.waitFor(failure('main', 'crashed'));
      await page.waitFor(shown('side', 'userCard'));
      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
      await follow(page, '/faulty');
      // Новое данное после сбоя — показ заново; повод уже отыгран.
      await page.waitFor(shown('main', 'faulty'));
    },
    SECONDS,
  );

  test(
    'вид бросил на новых данных: отказ на месте раздела',
    async () => {
      const { fixture, page } = await started(await breakingOn('Плохая'));
      await fixture.open(page);
      await page.waitFor(TITLE);
      await setValue(page, TITLE, 'Плохая');

      await page.click(SEND);

      await page.waitFor(failure('main', 'crashed'));
      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
    },
    SECONDS,
  );

  test(
    '«Повторить» после сбоя при показе',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/faulty');
      await page.waitFor(failure('main', 'crashed'));

      await page.click(RETRY);

      await page.waitFor(shown('main', 'faulty'));
    },
    SECONDS,
  );

  test(
    'вид упал после показа: отказ на месте, «Повторить» показывает',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/faulty-later');
      await page.waitFor(shown('main', 'faulty'));

      await page.click(`${region('main')} button[data-break]`);

      await page.waitFor(failure('main', 'crashed'));
      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
      await follow(page, '/faulty-later');
      await page.waitFor(shown('main', 'faulty'));
    },
    SECONDS,
  );

  test(
    'кусок не приехал: отказ, «Повторить» перезагружает страницу',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/missing');
      await page.waitFor(failure('main', 'unavailable'));
      await page.evaluate(`(() => { window.before = true; })()`);

      await page.clickToLoad(RETRY);

      await page.waitFor(shown('main', 'missing'));
      expect(await page.evaluate<boolean>(`window.before === true`)).toBe(
        false,
      );
    },
    SECONDS,
  );

  test(
    '«Назад» и «Вперёд» между React, Svelte и разделом без фреймворка',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/user');
      await page.waitFor(shown('main', 'userCard'));
      await follow(page, '/');
      await page.waitFor(shown('main', 'taskList'));
      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));

      await page.back();
      await page.waitFor(shown('main', 'taskList'));
      await page.back();
      await page.waitFor(shown('main', 'userCard'));
      await page.evaluate('history.forward()');
      await page.waitFor(shown('main', 'taskList'));
      await page.evaluate('history.forward()');
      await page.waitFor(shown('main', 'profileSummary'));
    },
    SECONDS,
  );

  test(
    'прямая ссылка на каждый раздел',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page);
      for (const [path, screen] of [
        ['/', 'taskList'],
        ['/user', 'userCard'],
        ['/profile', 'profileSummary'],
      ] as const) {
        await page.goto(`${fixture.origin}${path}`);
        await page.waitFor(shown('main', screen));
      }
    },
    SECONDS,
  );
});
