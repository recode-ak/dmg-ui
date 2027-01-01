import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { SvelteBuild } from '../packages/example/src/runners/web-app/server/svelte-build';
import { Browser } from './browser';

// Следующий шаг на том же экране: `ScreenView` остаётся, и кнопка держит фокус.
// `{#key}` по параметрам у того, кто ставит `ScreenView`, уводит фокус на
// заголовок — второе нажатие подряд новый шаг не отметит.

const SECONDS = 30_000;
const stops: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const KIT = join(
  import.meta.dir,
  '../packages/example/src/frontend/web-app-kit',
);
const ENTRY = join(import.meta.dir, 'screen-view-step.entry.ts');
const VIEW = join(import.meta.dir, 'screen-view-step.svelte');

const VIEW_SOURCE = `<script>
  import { sourceState } from 'dmg-ui/web-svelte';
  import ScreenView from '${KIT}/ScreenView.svelte';
  import { screenModel } from '${KIT}/screen-model';
  import { ScreenSession } from '${KIT}/screen-session';
  const { page, draws, keyed } = $props();
  const region = sourceState(ScreenSession.of(page).source);
  const model = $derived(screenModel(region.current, draws));
  const step = $derived(keyed ? JSON.stringify(model.params) : '');
</script>
{#key step}
  <ScreenView {page} {draws}>
    {#snippet body()}<p id="body">Тело {model.params.step}</p>{/snippet}
  </ScreenView>
{/key}
`;

/** Экран шага: «Готово» открывает следующий на том же экране. */
const ENTRY_SOURCE = `
import { mount } from 'svelte';
import View from './screen-view-step.svelte';
import { ViewCell } from '${join(import.meta.dir, '../packages/web-ui/src/view/view-cell')}';

const at = (step) => ({
  state: {
    status: 'ready',
    address: { screen: 'set/mod/step', params: { step } },
    view: { data: { step } },
    refreshing: false,
    issues: [],
  },
  forms: {
    forms: [{
      kind: 'action', name: 'done', key: 'r-' + step, label: 'Готово',
      description: '', primary: true, available: true,
    }],
    links: [],
    rows: [],
  },
});
const cell = new ViewCell(at(1));
const page = {
  source: cell,
  send: async () => {
    await new Promise((done) => setTimeout(done, 20));
    cell.set(at(cell.get().state.address.params.step + 1));
    return { kind: 'changed' };
  },
};
const target = document.querySelector('[data-region]');
mount(View, { target, props: {
  page,
  draws: () => ({ title: 'Шаг', show: ({ step }) => ({ title: 'Шаг ' + step }) }),
  keyed: location.hash === '#keyed',
} });
`;

const bundle = async (): Promise<string> => {
  const svelte = new SvelteBuild();
  const built = await Bun.build({
    entrypoints: [ENTRY],
    files: { [ENTRY]: ENTRY_SOURCE },
    target: 'browser',
    plugins: [
      {
        name: 'step-view',
        setup: (builder) => {
          builder.onLoad({ filter: /screen-view-step\.svelte$/ }, () => ({
            contents: svelte.compile(VIEW_SOURCE, VIEW),
            loader: 'js',
          }));
          builder.onResolve({ filter: /screen-view-step\.svelte$/ }, () => ({
            path: VIEW,
          }));
        },
      },
      svelte.plugin(),
    ],
  });
  const [output] = built.outputs;
  if (output === undefined) throw new Error('сборка пуста');
  return output.text();
};

const opened = async (hash: string) => {
  const script = await bundle();
  const server = Bun.serve({
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/step.js'
        ? new Response(script, {
            headers: { 'content-type': 'text/javascript' },
          })
        : new Response(
            '<!doctype html><meta charset="utf-8"><body><div data-region="main"></div><script type="module" src="/step.js"></script>',
            { headers: { 'content-type': 'text/html; charset=utf-8' } },
          ),
  });
  stops.push(() => server.stop(true));
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.keepWindowFocus();
  await page.goto(`http://127.0.0.1:${server.port}/${hash}`);
  await page.waitFor('button[type="submit"]');
  await page.evaluate(
    `document.querySelector('button[type="submit"]').focus()`,
  );
  return page;
};

const STEP = (step: number) =>
  `document.querySelector('h1').textContent === 'Шаг ${step}' && document.querySelector('#body').textContent === 'Тело ${step}'`;
const IDLE = `document.querySelector('[aria-busy]') === null`;
const FOCUS = 'document.activeElement.tagName';

describe('ScreenView — следующий шаг на том же экране', () => {
  test(
    'с `{#key}` фокус — на заголовке, второе нажатие ничего не отправляет',
    async () => {
      const page = await opened('#keyed');

      await page.press('Enter');
      await page.waitUntil(`${STEP(2)} && ${FOCUS} === 'H1'`);
      await page.press('Enter');
      await Bun.sleep(200);

      expect(await page.evaluate<boolean>(STEP(2))).toBe(true);
      expect(await page.evaluate<string>(FOCUS)).toBe('H1');
    },
    SECONDS,
  );

  test(
    'без него кнопка та же и в фокусе: листание подряд работает',
    async () => {
      const page = await opened('');

      await page.press('Enter');
      await page.waitUntil(`${STEP(2)} && ${IDLE}`);
      expect(await page.evaluate<string>(FOCUS)).toBe('BUTTON');
      await page.press('Enter');
      await page.waitUntil(STEP(3));
    },
    SECONDS,
  );
});
