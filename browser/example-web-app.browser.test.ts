import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import {
  ExampleWebAppFixture,
  type ExampleWebAppSetup,
} from './example-web-app.fixture';
import {
  failure,
  follow,
  openByAddress,
  RETRY,
  region,
  scripts,
  shown,
  unfoldNew,
} from './example-web-app.probes';

// Web-приложение в настоящем Chrome: разделы на Svelte, React и без
// фреймворка на одной странице, сломанный раздел не трогает остальные.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const started = async (setup?: ExampleWebAppSetup) => {
  const fixture = await ExampleWebAppFixture.start(tmp().path, setup);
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

const DRAFT = `${region('main')} section form input[name="title"]`;
const DRAFT_SEND = `${region('main')} section form:has(input[name="title"]) button[type="submit"]`;

const USER_CARD = join(
  import.meta.dir,
  '../packages/example/src/frontend/users/logic/view-user/user-card.scode.ts',
);

/** Модуль кода карточки, бросающий при исполнении верхнего уровня. */
const brokenCode = async () => ({
  [USER_CARD]: `${await Bun.file(USER_CARD).text()}
if (Date.now() > 0) throw new Error('сломанный модуль кода');
`,
});

/** Карточка пользователя, первое чтение которой не отвечает. */
const silentOnce = async () => {
  const source = await Bun.file(USER_CARD).text();
  const read = 'const user = await read(';
  if (!source.includes(read)) throw new Error('код карточки читает иначе');
  return {
    [USER_CARD]: source.replace(
      read,
      `if (!Reflect.get(globalThis, 'asked')) {
      Reflect.set(globalThis, 'asked', true);
      await new Promise(() => {});
    }
    ${read}`,
    ),
  };
};

const TASK_LIST = join(
  import.meta.dir,
  '../packages/example/src/frontend/todo/logic/shared/task-list.scode.ts',
);

/** Свой код страницы: его `load` и исполняется в web-приложении. */
const TASK_PAGE = join(
  import.meta.dir,
  '../packages/example/src/frontend/todo/logic/shared/task-list-page.ts',
);

/**
 * Список задач, у которого по `window.down` «Создать» падает, а чтение не
 * отвечает: сервис лежит, и записалось ли, неизвестно.
 */
const lying = async () => {
  const source = await Bun.file(TASK_LIST).text();
  const page = await Bun.file(TASK_PAGE).text();
  const action = '    create: {\n';
  const load = '    const listed = await read(';
  if (!source.includes(action) || !page.includes(load)) {
    throw new Error('код списка задач написан иначе');
  }
  const down = `Reflect.get(globalThis, 'down')`;
  return {
    [TASK_LIST]: source.replace(
      action,
      `${action}      command: ({ input }) => {
        if (${down}) throw new Error('сервис лежит');
        return { title: input.title };
      },\n`,
    ),
    [TASK_PAGE]: `import { CoreErrors, err } from 'dmg-core';\n${page.replace(
      load,
      `    if (${down}) {
      return err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }));
    }\n${load}`,
    )}`,
  };
};

const REGION_PLACE = join(
  import.meta.dir,
  '../packages/web-ui/src/module/region-place.ts',
);

/**
 * Первое чтение карточки бросает, а отказ, который можно повторить, каркас
 * ставит словами «Сейчас недоступно»: само это место приложению не вызвать.
 */
const unavailableOnce = async () => {
  const source = await Bun.file(USER_CARD).text();
  const place = await Bun.file(REGION_PLACE).text();
  const read = 'const user = await read(';
  const rule = "  if (status === 'refused' && !cut) {";
  if (!source.includes(read) || !place.includes(rule)) {
    throw new Error('код карточки или места области написан иначе');
  }
  return {
    [USER_CARD]: source.replace(
      read,
      `if (!Reflect.get(globalThis, 'asked')) {
      Reflect.set(globalThis, 'asked', true);
      throw new Error('сбой чтения');
    }
    ${read}`,
    ),
    [REGION_PLACE]: place.replace(
      rule,
      `  if (status === 'refused' && state.failed) return { kind: 'failed' };
${rule}`,
    ),
  };
};

const FAULT = join(
  import.meta.dir,
  '../packages/example/src/runners/web-app/modules/faulty/fault.ts',
);

/** Учебный вид, бросающий на двух первых показах: одного «Повторить» мало. */
const brokenTwice = async () => {
  const source = await Bun.file(FAULT).text();
  const once = 'if (due && !this.fired.has(when)) {';
  if (!source.includes(once)) throw new Error('учебный сбой написан иначе');
  return {
    [FAULT]: source.replace(
      once,
      `const broke = Number(Reflect.get(globalThis, 'broke') ?? 0);
    if (due && broke < 2) {
      Reflect.set(globalThis, 'broke', broke + 1);`,
    ),
  };
};

/** Задача из списка задач; ждёт, пока она появится в нём. */
const create = async (page: BrowserPage, title: string) => {
  await page.waitFor(TITLE);
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(SEND);
  await page.waitUntil(listed(title));
};

/** Профиль с разделом задач: он есть, пока у человека есть открытая задача. */
const openProfile = async (
  fixture: ExampleWebAppFixture,
  page: BrowserPage,
) => {
  await fixture.open(page);
  await create(page, 'Первая');
  await follow(page, '/profile');
  await page.waitFor(DRAFT);
  // Форма раздела свёрнута строкой: раскрывает человек.
  await page.click(
    `${region('main')} section details:has(input[name="title"]) > summary`,
  );
};

/** Есть ли в основной области строка с названием задачи. */
const listed = (title: string) =>
  `[...document.querySelectorAll('${region('main')} section p, ${region('main')} .app-deal h1')].some((line) => line.textContent.includes(${JSON.stringify(title)}))`;

/**
 * Фокус встал на элемент. Смена фокуса разметку не меняет, поэтому не
 * `waitUntil`, а взгляд каждый кадр.
 */
const focused = (page: BrowserPage, selector: string) =>
  page.evaluate<boolean>(`new Promise((done) => {
    let frames = 0;
    const look = () => {
      if (document.activeElement?.matches('${selector}')) done(true);
      else if (++frames > 300) done(false);
      else requestAnimationFrame(look);
    };
    look();
  })`);

/** Фокус встал на заголовок области. */
const headed = (page: BrowserPage, name: 'main' | 'side') =>
  focused(page, `${region(name)} h1`);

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
        window.words = [];
        new MutationObserver(() => {
          window.words.push(document.querySelector('${region('side')} .dmg-wait > p')?.textContent);
          const place = document.querySelector('${region('side')} [data-module-status]');
          window.seen.push(place?.getAttribute('data-module-status'));
        }).observe(document.querySelector('${region('side')}'), { subtree: true, attributes: true, childList: true });
      })()`);

      await openByAddress(page, '/user');

      await page.waitFor(shown('side', 'userCard'));
      await page.waitFor(shown('main', 'taskList'));
      expect(await scripts(page)).toContain(users);
      expect(await page.evaluate<string[]>('window.seen')).toContain('loading');
      expect(await page.evaluate<string[]>('window.words')).toContain(
        'Загружаем',
      );

      await page.click(`${region('side')} button[data-close]`);

      await page.waitUntil(
        `document.querySelector('${region('side')} [data-module-status="empty"]') !== null && document.querySelector('${region('side')} section') === null`,
      );
    },
    SECONDS,
  );

  test(
    'на узком экране впереди та область, экран в которой открыли последним',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page);
      await page.view({ width: 360, height: 740, theme: 'light' });
      await page.waitFor(shown('main', 'taskList'));
      const visible = (name: 'main' | 'side') =>
        page.evaluate<boolean>(
          `document.querySelector('${region(name)}').checkVisibility()`,
        );

      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
      expect(await visible('main')).toBe(false);

      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
      await page.waitUntil(
        `[...document.querySelectorAll('${region('main')} section h1')].some((part) => part.textContent === 'Анна' && part.checkVisibility())`,
      );
      expect(await visible('side')).toBe(false);

      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
      expect(await visible('side')).toBe(true);

      await page.click(`${region('side')} button[data-close]`);
      await page.waitUntil(
        `document.querySelector('${region('main')}').checkVisibility()`,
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
      await unfoldNew(page);
      await page.evaluate(`document.querySelector('${TITLE}').focus()`);
      await setValue(page, TITLE, 'Набираю');
      await page.evaluate(`(() => {
        document.querySelector('${TITLE}').mark = 'тот же';
      })()`);

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(TITLE);
      await unfoldNew(other);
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
    'без фреймворка: перерисовка области не теряет набранное и фокус',
    async () => {
      const { fixture, page } = await started();
      await openProfile(fixture, page);
      await page.evaluate(`(() => {
        const input = document.querySelector('${DRAFT}');
        input.focus();
      })()`);
      await page.insertText('Набираю');

      // Действие без вопроса, нажатое из кода, — перерисовка с формой на месте:
      // занятость приходит и уходит, поле и фокус те же.
      await page.evaluate(`(() => {
        const main = document.querySelector('${region('main')}');
        document.querySelector('${DRAFT}').mark = 'тот же';
        window.busied = 0;
        new MutationObserver((records) => {
          window.busied += records.filter((record) => record.target.getAttribute('aria-busy') === 'true').length;
        }).observe(main, { subtree: true, attributeFilter: ['aria-busy'] });
        [...main.querySelectorAll('button')].find((item) => item.textContent.trim() === 'Учётная запись').click();
      })()`);
      await page.waitFor(shown('side', 'userCard'));
      await page.waitUntil(
        `window.busied > 0 && document.querySelector('${region('main')} [aria-busy="true"]') === null`,
      );
      expect(
        await page.evaluate<unknown[]>(`(() => {
          const input = document.querySelector('${DRAFT}');
          return [input.value, input.mark, document.activeElement === input];
        })()`),
      ).toEqual(['Набираю', 'тот же', true]);
      await page.click(`${region('side')} [data-close]`);
      await page.waitUntil(
        `document.querySelector('${region('side')} [data-close]') === null`,
      );

      // Вопрос подтверждения формы убирает; «Отмена» возвращает их с
      // набранным, а фокус — на кнопку, что спросила.
      await page.clickText('Выполнить все');
      await page.waitFor(`${region('main')} [data-question]`);
      expect(
        await page.evaluate<boolean>(
          `document.activeElement === document.querySelector('${region('main')} [data-question]') && document.querySelector('${DRAFT}') === null`,
        ),
      ).toBe(true);
      await page.clickText('Отмена', `${region('main')} [data-question]`);
      await page.waitFor(DRAFT);
      expect(
        await page.evaluate<string[]>(
          `[document.querySelector('${DRAFT}').value, document.activeElement.textContent]`,
        ),
      ).toEqual(['Набираю', 'Выполнить все']);

      // Перерисовка с формами на месте — обрыв связи: поле то же.
      await page.evaluate(`document.querySelector('${DRAFT}').mark = 'тот же'`);
      await fixture.halt();
      await page.waitFor(`${DRAFT_SEND}[aria-disabled="true"]`);
      expect(
        await page.evaluate<unknown[]>(`(() => {
          const input = document.querySelector('${DRAFT}');
          return [input.value, input.mark];
        })()`),
      ).toEqual(['Набираю', 'тот же']);
    },
    SECONDS,
  );

  test(
    'без фреймворка: щелчок сразу после печати и Enter отправляют форму',
    async () => {
      const { fixture, page } = await started();
      await openProfile(fixture, page);

      for (const [title, submit] of [
        ['Щелчком', () => page.mouseClick(DRAFT_SEND)],
        ['Энтером', () => page.press('Enter')],
      ] as const) {
        await page.evaluate(`document.querySelector('${DRAFT}').focus()`);
        await page.insertText(title);
        await submit();
        // Отправленная форма забыта: поле снова пустое.
        // На пределе открытых задач формы больше нет.
        await page.waitUntil(
          `(document.querySelector('${DRAFT}')?.value ?? '') === ''`,
        );
      }

      // Обе задачи дошли: открытых на пределе, недоступное не рисуется.
      await page.waitUntil(`document.querySelector('${DRAFT}') === null`);
    },
    SECONDS,
  );

  test(
    'вид упал при показе: меню и соседняя область работают, «Повторить» показывает',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));

      await follow(page, '/faulty');

      await page.waitFor(failure('main', 'crashed'));
      await page.waitFor(shown('side', 'userCard'));
      await follow(page, '/profile');
      await page.waitFor(shown('main', 'profileSummary'));
      await follow(page, '/faulty');
      // Другой модуль в области и обратно — новый показ; повод уже отыгран.
      await page.waitFor(shown('main', 'faulty'));
    },
    SECONDS,
  );

  test(
    'вид бросил на новых данных: отказ на месте раздела',
    async () => {
      const { fixture, page } = await started({
        files: await breakingOn('Плохая'),
      });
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

      // Нажатие теста фокус не переносит — ставим его, как клавиатура.
      await page.evaluate(`document.querySelector('${RETRY}').focus()`);
      await page.click(RETRY);

      await page.waitFor(shown('main', 'faulty'));
      // Кнопка пропала вместе с отказом — фокус на заголовке раздела.
      expect(await headed(page, 'main')).toBe(true);
    },
    SECONDS,
  );

  test(
    '«Повторить» и снова отказ: фокус на новой кнопке «Повторить»',
    async () => {
      const { fixture, page } = await started({ files: await brokenTwice() });
      await fixture.open(page, '/faulty');
      await page.waitFor(failure('main', 'crashed'));
      await page.evaluate(`(() => {
        const button = document.querySelector('${RETRY}');
        button.mark = 'прежняя';
        button.focus();
      })()`);

      await page.click(RETRY);

      await page.waitUntil(
        `document.querySelector('${RETRY}') !== null && document.querySelector('${RETRY}').mark === undefined`,
      );
      expect(await focused(page, RETRY)).toBe(true);

      await page.click(RETRY);

      await page.waitFor(shown('main', 'faulty'));
      expect(await headed(page, 'main')).toBe(true);
    },
    SECONDS,
  );

  test(
    'вид упал после показа: отказ на месте, «Повторить» показывает',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/faulty-later');
      await page.waitFor(shown('main', 'faulty'));
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));

      await page.click(`${region('main')} button[data-break]`);

      await page.waitFor(failure('main', 'crashed'));
      await page.waitFor(shown('side', 'userCard'));

      await page.click(RETRY);

      await page.waitFor(shown('main', 'faulty'));
      expect(await headed(page, 'main')).toBe(true);
      await page.waitFor(shown('side', 'userCard'));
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
    'после старта разделы просят только куски видов',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      const code = [fixture.chunkOf('web-app/web-app-codes.ts')];
      const atStart = await scripts(page);
      expect(atStart).toEqual(expect.arrayContaining(code));

      for (const [path, screen] of [
        ['/user', 'userCard'],
        ['/profile', 'profileSummary'],
        ['/missing', 'missing'],
      ] as const) {
        await openByAddress(page, path);
        if (screen === 'missing') {
          await page.waitFor(failure('main', 'unavailable'));
          // Отказ места — деталями пакета: слово и «Повторить» рядом.
          await page.waitFor(
            `${region('main')} .dmg-slot > [data-module-failure] + button.dmg-alt`,
          );
        } else await page.waitFor(`[data-screen$="${screen}"]`);
      }

      const later = (await scripts(page)).filter(
        (path) => !atStart.includes(path),
      );
      expect(later).toContain(
        fixture.chunkOf('frontend/users/web-app/index.ts'),
      );
      expect(later.filter((path) => code.includes(path))).toEqual([]);
    },
    SECONDS,
  );

  test(
    'код экрана не приехал при старте: отказ и «Обновить»',
    async () => {
      const { fixture, page } = await started({
        flaky: 'web-app/web-app-codes.ts',
      });
      await fixture.open(page);
      await page.waitUntil(
        `document.body.innerText.includes('Сейчас недоступно')`,
      );
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('[data-region]').length`,
        ),
      ).toBe(0);

      await page.clickToLoad('body > button');

      await page.waitFor(shown('main', 'taskList'));
    },
    SECONDS,
  );

  test(
    'модуль кода бросил при загрузке: слова отказа и «Повторить», не заготовка',
    async () => {
      const { fixture, page } = await started({ files: await brokenCode() });
      // Гостем: кнопки входа на странице отказа нет.
      await page.goto(fixture.origin);

      await page.waitUntil(
        `document.body.innerText.includes('Сейчас недоступно')`,
      );
      expect(
        await page.evaluate<string>(
          `document.querySelector('body > button').textContent`,
        ),
      ).toBe('Повторить');
      expect(
        await page.evaluate<boolean>(
          `document.body.innerText.includes('Загружаем')`,
        ),
      ).toBe(false);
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

describe('web-приложение: экран не прочитан (D-UI-249)', () => {
  test(
    '«Повторить» на `/user` без ответа: карточка в main, записей истории не прибавилось',
    async () => {
      const { fixture, page } = await started({ files: await silentOnce() });
      await fixture.open(page, '/user');
      const retry = `${region('main')} .dmg-wait button`;
      await page.waitFor(retry);
      const records = await page.evaluate<number>('history.length');

      await page.click(retry);

      await page.waitFor(shown('main', 'userCard'));
      // Кнопка пропала вместе с ожиданием — фокус на заголовке области.
      expect(await headed(page, 'main')).toBe(true);
      expect(await page.evaluate<number>('history.length')).toBe(records);
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${region('side')} section[data-screen]') === null`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );
});

describe('web-приложение: кнопки каркаса на месте области', () => {
  test(
    'вход на месте раздела; «Повторить» открывает экран',
    async () => {
      const { fixture, page } = await started({
        files: await unavailableOnce(),
      });
      await fixture.open(page, '/', null);
      await page.waitFor(`${region('main')} [data-place="signIn"] button`);

      await page.clickToLoad('form[action="/_enter/anna"] button');
      await openByAddress(page, '/user');
      const retry = `${region('side')} [data-place="failed"] button`;
      await page.waitFor(retry);

      await page.click(retry);

      await page.waitFor(shown('side', 'userCard'));
      expect(await headed(page, 'side')).toBe(true);
    },
    SECONDS,
  );
});

describe('web-приложение: действие могло записаться (D-UI-248)', () => {
  test(
    '«Проверить»: сервис лежит — прежний экран и причина, ожил — «Обновлено»; кнопка и фокус на месте',
    async () => {
      const { fixture, page } = await started({ files: await lying() });
      await fixture.open(page);
      await create(page, 'Первая');
      const note = `${region('main')} [data-answer]`;
      const check = `${region('main')} [data-answer] + button`;
      const said = `document.querySelector('${note}')?.textContent.trim() ?? ''`;
      await page.evaluate('void (window.down = true)');
      await unfoldNew(page);
      await setValue(page, TITLE, 'Вторая');
      await page.click(SEND);
      await page.waitFor(check);
      expect(await page.evaluate<string>(said)).toContain(
        'Записалось ли, неизвестно',
      );

      await page.click(check);

      await page.waitUntil(`(${said}).startsWith('Проверить не удалось')`);
      expect(await page.evaluate<boolean>(listed('Первая'))).toBe(true);
      expect(
        await page.evaluate<string>(`document.querySelector('${TITLE}').value`),
      ).toBe('Вторая');

      await page.evaluate('void (window.down = false)');
      // Нажатие теста фокус не переносит — ставим его, как мышь и клавиатура.
      await page.evaluate(`document.querySelector('${check}').focus()`);
      await page.click(check);

      await page.waitUntil(`(${said}).startsWith('Обновлено')`);
      expect(
        await page.evaluate<string>(
          'document.activeElement?.textContent.trim()',
        ),
      ).toBe('Проверить');
    },
    SECONDS,
  );
});

describe('web-приложение без связи', () => {
  test(
    'раздел, открытый при выключенном сервере, открывается сам, когда сервер вернулся',
    async () => {
      const { fixture, page } = await started();
      const users = fixture.chunkOf('frontend/users/web-app/index.ts');
      await fixture.open(page);
      await page.waitFor(shown('main', 'taskList'));
      await fixture.halt();
      await page.waitFor('[data-notice="offline"]');

      await openByAddress(page, '/user');

      await page.waitFor(`${region('side')} [data-module-status="waiting"]`);
      expect(await scripts(page)).not.toContain(users);
      await fixture.resume();
      await page.waitFor(shown('side', 'userCard'));
      await page.waitUntil(
        `document.querySelector('[data-notice="offline"]') === null`,
      );
    },
    2 * SECONDS,
  );
});

describe('web-приложение гостю', () => {
  const FIELD = `${region('main')} textarea`;
  const RECORD = `${region('main')} form button`;
  const text = (part: string) =>
    `document.body.textContent.includes(${JSON.stringify(part)})`;

  test(
    '«Объявления» читаются без входа; вошедший записывает в задачи',
    async () => {
      const { fixture, page } = await started();
      await fixture.open(page, '/', null);
      await page.waitUntil(text('Войди, чтобы открыть'));

      await page.goto(`${fixture.origin}/announcements`);
      await page.waitUntil(text('Объявления можно читать и без входа'));
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('${FIELD}') === null`,
        ),
      ).toBe(true);

      await page.clickToLoad('form[action="/_enter/anna"] button');

      await page.waitFor(FIELD);
      expect(await page.evaluate<string>('location.pathname')).toBe(
        '/announcements',
      );
      await setValue(page, FIELD, 'Набрано');
      await page.click(RECORD);
      await page.waitUntil(text('Записано — смотри в «Задачах»'));
      expect(
        await page.evaluate<string>(`document.querySelector('${FIELD}').value`),
      ).toBe('');

      await follow(page, '/');
      await page.waitUntil(listed('Набрано'));
    },
    SECONDS,
  );
});

describe('web-приложение: права и человек на открытой странице', () => {
  const REFUSAL =
    'Карточку пользователя видит сам пользователь или администратор';
  const sideSays = (part: string) =>
    `document.querySelector('${region('side')}').textContent.includes(${JSON.stringify(part)})`;
  const field = (page: BrowserPage) =>
    page.evaluate<unknown[]>(`(() => {
      const input = document.querySelector('${TITLE}');
      return [input.value, input.mark, document.activeElement === input, location.pathname];
    })()`);

  test(
    'права посреди ввода: карточка появилась и ушла, поле то же',
    async () => {
      const { fixture, browser, page } = await started();
      await fixture.open(page, '/', 'boris');
      await page.waitFor(TITLE);
      // Пункта в меню нет — адрес открывает ссылка на странице.
      await openByAddress(page, '/user');
      await page.waitUntil(sideSays(REFUSAL));
      await page.evaluate(`(() => {
        const input = document.querySelector('${TITLE}');
        input.focus();
        input.mark = 'тот же';
      })()`);
      await page.insertText('Набираю');
      const path = await page.evaluate<string>('location.pathname');
      const [typed] = await field(page);
      expect(typed).toContain('Набираю');
      const kept = [typed, 'тот же', true, path];

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.click('button[data-rights]');

      await page.waitFor(shown('side', 'userCard'));
      expect(await field(page)).toEqual(kept);

      await other.click('button[data-rights]');

      await page.waitUntil(sideSays(REFUSAL));
      expect(await field(page)).toEqual(kept);
    },
    SECONDS,
  );

  test(
    'вторая вкладка вошла другим человеком: первая перезагрузилась без набранного',
    async () => {
      const { fixture, browser, page } = await started();
      const NOTE = `${region('main')} textarea`;
      await fixture.open(page, '/', 'boris');
      await page.waitFor(TITLE);
      await page.evaluate(`document.querySelector('${TITLE}').focus()`);
      await page.insertText('Задача Бориса');
      expect(
        await page.evaluate<string>(`document.querySelector('${TITLE}').value`),
      ).toContain('Бориса');
      await follow(page, '/announcements');
      await page.waitFor(NOTE);
      await page.evaluate(`document.querySelector('${NOTE}').focus()`);
      await page.insertText('Объявление Бориса');

      // Что уходящая страница оставит в записи истории: новая пишет уже своё.
      await page.evaluate(`(() => {
        const replace = history.replaceState.bind(history);
        history.replaceState = (state, ...rest) => {
          sessionStorage.setItem('left', String(state));
          replace(state, ...rest);
        };
      })()`);

      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.clickToLoad('form[action="/_enter/anna"] button');

      await page.untilLoaded(() => fixture.restart());

      await page.waitUntil(
        `document.querySelector('.app-me > summary')?.textContent.trim() === 'Анна' && document.querySelector('${NOTE}') !== null`,
      );
      expect(
        await page.evaluate<string>(`document.querySelector('${NOTE}').value`),
      ).toBe('');
      expect(
        await page.evaluate<string>(`sessionStorage.getItem('left')`),
      ).toBe('null');
      await follow(page, '/');
      await page.waitFor(TITLE);
      expect(
        await page.evaluate<string>(`document.querySelector('${TITLE}').value`),
      ).not.toContain('Бориса');
    },
    SECONDS,
  );
});
