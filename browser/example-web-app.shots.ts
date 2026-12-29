// Снимки экранов web-приложения:
// `bun browser/example-web-app.shots.ts <каталог> [имена экранов через запятую]`.
// Падает на прокрутке вбок и на области нажатия меньше 44 px.

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  follow,
  OPEN_TASKS,
  openByAddress,
  region,
  shown,
  unfoldNew,
} from './example-web-app.probes';

const WIDTHS = [
  { width: 360, height: 740 },
  // Тот же телефон с текстом вдвое крупнее.
  { width: 360, height: 740, large: true },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

const THEMES = ['light', 'dark'] as const;

/** Дольше срока очертаний и слова ожидания. */
const WORD_MS = 2_500;

const MAIN = resolve(
  import.meta.dir,
  '../packages/example/src/runners/web-app/client/main.ts',
);

type Screen = {
  readonly name: string;
  /** Подмены клиента (без него страница остаётся заготовкой) и задержка. */
  readonly setup?: ExampleWebAppSetup;
  /** Без входа: снимает гость. */
  readonly guest?: true;
  ready(page: BrowserPage, fixture: ExampleWebAppFixture): Promise<void>;
};

const form = (name: string) => `${region('main')} form[data-form="${name}"]`;
const TITLE = `${form('create')} input[name="title"]`;
const CREATE = `${form('create')} button[type="submit"]`;

/** Дольше срока строки «Ответа пока нет». */
const LATE_MS = 6_000;

const TITLES = [
  'Купить хлеб',
  'Записаться к врачу и узнать, какие анализы сдать заранее',
];

const list = async (page: BrowserPage) => {
  await page.waitFor(shown('main', 'taskList'));
  await page.waitFor(TITLE);
};

const add = async (page: BrowserPage, title: string, open: number) => {
  await unfoldNew(page);
  await setValue(page, TITLE, title);
  await page.click(CREATE);
  await page.waitUntil(`${OPEN_TASKS} === ${open}`);
};

const complete = async (page: BrowserPage, done: number) => {
  await page.click(DEAL);
  await page.waitUntil(`${DONE_TASKS} === ${done}`);
};

/** Две задачи: одна выполнена — на экране дело и «Сделано». */
const seeded = async (page: BrowserPage) => {
  await list(page);
  for (const [at, title] of TITLES.entries()) await add(page, title, at + 1);
  await complete(page, 1);
};

/** Дольше срока полосы «Нет связи». */
const STRIP_MS = 3_500;

/** Сервер выключен, полоса о связи уже видна. */
const cut = async (page: BrowserPage, fixture: ExampleWebAppFixture) => {
  await seeded(page);
  await fixture.halt();
  await page.waitFor('[data-notice="offline"]');
  await Bun.sleep(STRIP_MS);
};

/** Следующая страница списка, ответ на которую задержан: на месте очертания. */
const paging = async (page: BrowserPage) => {
  await list(page);
  // Страница — десять строк: одиннадцатая задача заводит вторую.
  for (let done = 1; done <= 11; done += 1) {
    await add(page, `Дело ${done}`, 1);
    await page.click(DEAL);
    await page.waitUntil(`${OPEN_TASKS} === 0`);
  }
  await Bun.sleep(WORD_MS);
  await page.evaluate(`(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      setTimeout(() => send.call(this, data), 60_000);
    };
  })()`);
  await page.clickText('Дальше', region('main'));
  await Bun.sleep(WORD_MS);
};

/** Профиль с разделом задач: две открытые. */
const profile = async (page: BrowserPage) => {
  await list(page);
  for (const [at, title] of TITLES.entries()) await add(page, title, at + 1);
  await follow(page, '/profile');
  await page.waitFor(`${region('main')} .dmg-rows > li`);
};

const news = async (page: BrowserPage) => {
  await follow(page, '/announcements');
  await page.waitUntil(
    `document.querySelector('${region('main')} li') !== null`,
  );
};

const SCREENS: readonly Screen[] = [
  { name: 'list', ready: seeded },
  {
    name: 'person',
    ready: async (page) => {
      await seeded(page);
      await openByAddress(page, '/user');
      await page.waitFor(shown('side', 'userCard'));
    },
  },
  {
    name: 'card',
    ready: async (page) => {
      await seeded(page);
      await add(page, 'Полить цветы', 2);
      await page.click(`${region('main')} .app-deal .dmg-acts > .dmg-alt`);
      await page.waitFor(shown('side', 'taskCard'));
      await page.waitFor(`${region('side')} .dmg-go`);
    },
  },
  {
    name: 'create',
    ready: async (page) => {
      await seeded(page);
      await unfoldNew(page);
    },
  },
  {
    name: 'plan',
    ready: async (page) => {
      await seeded(page);
      await unfoldNew(page);
      await page.click(`${region('main')} [data-open="plan"]`);
      await page.waitFor(form('plan'));
    },
  },
  {
    name: 'confirm',
    ready: async (page) => {
      await seeded(page);
      await add(page, 'Полить цветы', 2);
      await page.click(`${region('main')} [data-open="several"]`);
      await page.click(`${region('main')} section .app-pick input`);
      await page.click(`${form('completeSelected')} button`);
      await page.waitFor(`${region('main')} [data-question]`);
    },
  },
  {
    name: 'busy',
    setup: { delayMs: 60_000 },
    ready: async (page) => {
      await list(page);
      await setValue(page, TITLE, 'Забрать посылку');
      await page.click(CREATE);
      await Bun.sleep(LATE_MS);
    },
  },
  { name: 'offline', ready: cut },
  {
    name: 'waiting',
    ready: async (page, fixture) => {
      await cut(page, fixture);
      await follow(page, '/profile');
      await Bun.sleep(WORD_MS);
    },
  },
  { name: 'wait', ready: paging },
  {
    name: 'failed',
    setup: { flaky: 'todo/logic/shared/task-list-page.ts' },
    // Кусок отдаётся через раз: первый заход сделал вход, этот — третий.
    ready: async (page, fixture) => {
      await page.goto(`${fixture.origin}/`);
      await page.waitFor('body > button');
    },
  },
  {
    name: 'guest',
    guest: true,
    ready: () => Bun.sleep(WORD_MS),
  },
  { name: 'news', ready: news },
  { name: 'newsguest', guest: true, ready: news },
  { name: 'profile', ready: profile },
  {
    name: 'user',
    ready: async (page) => {
      await profile(page);
      await page.click(
        `${region('main')} form[data-form="accountSection.card"] button`,
      );
      await page.waitFor(shown('side', 'userCard'));
    },
  },
  {
    name: 'me',
    ready: async (page) => {
      await seeded(page);
      await page.click('.app-me > summary');
    },
  },
  {
    name: 'start',
    setup: { files: { [MAIN]: 'export {};' } },
    ready: () => Bun.sleep(WORD_MS),
  },
];

/** Видимое, чем нажимают; отметку меряет её подпись. */
const FAULTS = `(() => {
  const found = [];
  const overflow = document.documentElement.scrollWidth - innerWidth;
  if (overflow > 0) found.push('прокрутка вбок: ' + overflow + ' px');
  const targets = 'button, a[href], input, summary, select, textarea, label.dmg-pick';
  for (const node of document.querySelectorAll(targets)) {
    if (node.matches('.dmg-pick input')) continue;
    if (!node.checkVisibility({ visibilityProperty: true })) continue;
    const { width, height } = node.getBoundingClientRect();
    if (width >= 43.5 && height >= 43.5) continue;
    found.push(node.outerHTML.slice(0, 80) + ' — ' + Math.round(width) + '×' + Math.round(height));
  }
  return found;
})()`;

const [out, only] = process.argv.slice(2);
if (out === undefined) throw new Error('Нужен каталог снимков');
await mkdir(out, { recursive: true });

const faults: string[] = [];
let taken = 0;
const browser = await Browser.launch();
try {
  const names = only?.split(',');
  const screens = SCREENS.filter(({ name }) => names?.includes(name) ?? true);
  for (const { name, setup, guest, ready } of screens) {
    for (const size of WIDTHS) {
      for (const theme of THEMES) {
        // Свой мир на каждый снимок: задачи прошлого в него не попадают.
        const data = await mkdtemp(join(tmpdir(), 'example-web-app-shots-'));
        const fixture = await ExampleWebAppFixture.start(data, setup);
        try {
          const page = await browser.newPage();
          // Без клиента входить нечем: заготовку видит и гость.
          if (setup?.files === undefined && !guest) await fixture.open(page);
          // Окно — после входа: вход ставит своё.
          await page.view({ width: size.width, height: size.height, theme });
          await page.goto(`${fixture.origin}/`);
          await ready(page, fixture);
          const large = 'large' in size;
          if (large) {
            await page.evaluate(
              `void (document.documentElement.style.fontSize = '200%')`,
            );
          }
          const shot = `${name}-${size.width}${large ? 'x2' : ''}-${theme}`;
          await page.shot(join(out, `${shot}.png`));
          taken += 1;
          for (const fault of await page.evaluate<string[]>(FAULTS)) {
            faults.push(`${shot}: ${fault}`);
          }
        } finally {
          await fixture.stop();
          await rm(data, { recursive: true, force: true });
        }
      }
    }
  }
} finally {
  await browser.close();
}

console.log(`Снимков: ${taken}, каталог: ${out}`);
if (faults.length > 0) {
  console.error(faults.join('\n'));
  process.exit(1);
}
