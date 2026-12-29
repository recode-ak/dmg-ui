// Снимки экранов web-приложения: `bun browser/example-web-app.shots.ts <каталог>`.
// Падает на прокрутке вбок и на области нажатия меньше 44 px.

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { shown } from './example-web-app.probes';

const WIDTHS = [
  { width: 360, height: 740 },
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
  /** Подмены клиента: страница без него остаётся заготовкой. */
  readonly files?: Readonly<Record<string, string>>;
  ready(page: BrowserPage): Promise<void>;
};

const SCREENS: readonly Screen[] = [
  {
    name: 'list',
    ready: (page) => page.waitFor(shown('main', 'taskList')),
  },
  {
    name: 'start',
    files: { [MAIN]: 'export {};' },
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

const [out] = process.argv.slice(2);
if (out === undefined) throw new Error('Нужен каталог снимков');
await mkdir(out, { recursive: true });

const faults: string[] = [];
let taken = 0;
const browser = await Browser.launch();
try {
  for (const { name, files, ready } of SCREENS) {
    const data = await mkdtemp(join(tmpdir(), 'example-web-app-shots-'));
    const fixture = await ExampleWebAppFixture.start(
      data,
      files === undefined ? {} : { files },
    );
    try {
      const page = await browser.newPage();
      // Без клиента входить нечем: заготовку видит и гость.
      if (files === undefined) await fixture.open(page);
      for (const size of WIDTHS) {
        for (const theme of THEMES) {
          await page.view({ ...size, theme });
          await page.goto(`${fixture.origin}/`);
          await ready(page);
          const shot = `${name}-${size.width}-${theme}`;
          await page.shot(join(out, `${shot}.png`));
          taken += 1;
          for (const fault of await page.evaluate<string[]>(FAULTS)) {
            faults.push(`${shot}: ${fault}`);
          }
        }
      }
    } finally {
      await fixture.stop();
      await rm(data, { recursive: true, force: true });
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
