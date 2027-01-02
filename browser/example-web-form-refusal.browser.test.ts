import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { ClientBundle } from '../packages/example/src/runners/web/server/client-bundle';
import { CLIENT_ENTRY } from '../packages/example/src/runners/web/server/client-bundle.const';
import { WebServer } from '../packages/example/src/runners/web/server/web-server';
import { STYLES_FILE } from '../packages/example/src/runners/web/server/web-server.const';
import type { WebAssets } from '../packages/example/src/runners/web/server/web-server.types';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import {
  RECORD_SENDS,
  regionHas,
  requestIdsOf,
  setValue,
} from './example-web.probes';

// Отказ кодом `catches` с `form` на странице в настоящем Chrome (D-UI-235):
// форма и введённое на месте, текст отказа виден, `caught` экрана не зовётся,
// повтор идёт с тем же `requestId` и проходит. Учебный экран такого кода не
// объявляет — образец живёт только здесь: в сборке клиента этого теста список
// задач дополнен кодом на форме и шагом `caught` у «Создать». Отказ — ответом
// на вызов вместо сервера. Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-form-refusal-browser-');
const stops: Array<() => unknown> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const TITLE = '.region-main input[name="title"]';
const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const ROWS = '.region-main .rows li';
const CAUGHT_FLAG = '__screenCaught';
/** Код на форме в сборке: `true` сборщик вправе записать как `!0`. */
const FORM_CATCH = /SERVICE_UNAVAILABLE,\s*form:\s*(?:true|!0)/;

/**
 * Ответ UC на проводе и слова человеку: исход команды неизвестен. Литералом: каталог ошибок лежит в
 * `dmg-core`, а его `browser/` не импортирует (`core-import-scanner`).
 */
const UNAVAILABLE = {
  ok: false,
  error: {
    code: 'SERVICE_UNAVAILABLE',
    kind: 'internal',
    payload: { service: 'tasks' },
  },
};
const UNSURE_TEXT = 'Получилось ли, пока неизвестно.';

const SOURCES = resolve(import.meta.dir, '../packages/example/src');

/** Правки исходников образца: файл и пары «что было → что стало». */
const SAMPLE: ReadonlyArray<
  readonly [string, ReadonlyArray<readonly [string, string]>]
> = [
  [
    'platform/ui/todo/shared/task-list.screen.ts',
    [
      [
        "import { F } from 'dmg-core';",
        "import { CoreErrors, F } from 'dmg-core';",
      ],
      [
        '    TaskErrors.ALREADY_DONE,\n  ],',
        '    TaskErrors.ALREADY_DONE,\n    { error: CoreErrors.SERVICE_UNAVAILABLE, form: true },\n  ],',
      ],
    ],
  ],
  [
    'frontend/todo/logic/shared/task-list.scode.ts',
    [
      [
        '    create: {\n',
        `    create: {
      caught: ({ params }) => {
        Object.assign(globalThis, { ${CAUGHT_FLAG}: true });
        return TaskListScreenDef.at(params);
      },
`,
      ],
    ],
  ],
];

/** Сборка клиента с образцом: правки — поверх файлов диска, сами файлы не меняются. */
const sampleAssets = async (): Promise<WebAssets> => {
  const files: Record<string, string> = {};
  for (const [path, edits] of SAMPLE) {
    const file = resolve(SOURCES, path);
    let text = await Bun.file(file).text();
    for (const [was, now] of edits) {
      if (!text.includes(was)) throw new Error(`${path}: нет «${was}»`);
      text = text.replace(was, now);
    }
    files[file] = text;
  }
  const bundle = await ClientBundle.build({ entry: CLIENT_ENTRY, files });
  // Без подмены тест был бы зелёным вхолостую: незнакомый код тоже остаётся на форме.
  if (!bundle.code.includes(CAUGHT_FLAG) || !FORM_CATCH.test(bundle.code)) {
    throw new Error('образец не попал в сборку клиента');
  }
  return { code: bundle.code, styles: await Bun.file(STYLES_FILE).text() };
};

/** Следующий вызов UC `uc` до сервера не доходит: на него отвечает отказ `error`. */
const refuseNextCall = (uc: string, result: unknown) => `(() => {
  const recorder = WebSocket.prototype.send;
  WebSocket.prototype.send = function (...args) {
    const text = String(args[0]);
    const message = JSON.parse(text);
    if (message.kind !== 'call' || message.call?.uc !== ${JSON.stringify(uc)}) {
      return recorder.apply(this, args);
    }
    WebSocket.prototype.send = recorder;
    window.__frames.push(text);
    const data = JSON.stringify({ kind: 'result', id: message.id, result: ${JSON.stringify(result)} });
    setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data })));
  };
})()`;

/** Анна вошла на страницу с образцом, отправки по WebSocket записываются. */
const started = async (): Promise<BrowserPage> => {
  const assets = await sampleAssets();
  const loading = spyOn(
    WebServer as unknown as { loadAssets: () => Promise<WebAssets> },
    'loadAssets',
  ).mockResolvedValue(assets);
  stops.push(() => loading.mockRestore());
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor(CREATE_SUBMIT);
  await page.evaluate(RECORD_SENDS);
  return page;
};

const rowCount = (count: number) =>
  `document.querySelectorAll(${JSON.stringify(ROWS)}).length === ${count}`;

const titleOf = (page: BrowserPage) =>
  page.evaluate<string | undefined>(
    `document.querySelector(${JSON.stringify(TITLE)})?.value`,
  );

describe('отказ команды кодом catches с form', () => {
  test(
    'форма и введённое на месте, сказано, что исход неизвестен, caught экрана не позван; повторная отправка проходит с тем же requestId',
    async () => {
      const page = await started();
      await setValue(page, TITLE, 'Хлеб');
      await page.evaluate(refuseNextCall('createTask', UNAVAILABLE));

      await page.click(CREATE_SUBMIT);

      // Ждём любой из двух исходов, чтобы сбой называл причину, а не таймаут.
      await page.waitUntil(
        `window.${CAUGHT_FLAG} === true || ${regionHas('main', UNSURE_TEXT)}`,
      );
      expect(
        await page.evaluate<boolean>(`window.${CAUGHT_FLAG} === true`),
      ).toBe(false);
      expect(await titleOf(page)).toBe('Хлеб');
      expect(await page.evaluate<boolean>(rowCount(0))).toBe(true);

      await page.click(CREATE_SUBMIT);

      await page.waitUntil(rowCount(1));
      expect(await page.text(ROWS)).toContain('Хлеб');
      const ids = await requestIdsOf(page, 'createTask');
      expect(ids).toHaveLength(2);
      expect(ids[1]).toBe(ids[0]);
    },
    SECONDS,
  );
});
