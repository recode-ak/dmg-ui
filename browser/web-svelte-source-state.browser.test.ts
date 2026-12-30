import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { SvelteBuild } from '../packages/example/src/runners/web-app/server/svelte-build';
import { Browser } from './browser';

// `sourceState` из `dmg-ui/web-svelte` в настоящем Svelte: клиентская сборка
// `svelte/reactivity` есть только в браузере, под `bun test` она пуста.

const SECONDS = 30_000;
const stops: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const ROOT = join(import.meta.dir, '..');
const ENTRY = join(import.meta.dir, 'source-state-probe.entry.ts');
const VIEW = join(import.meta.dir, 'source-state-probe.svelte');

/** Вид с двумя чтениями одного значения. */
const VIEW_SOURCE = `<script>
  import { sourceState } from '${ROOT}/packages/web-svelte/src/source-state';
  let { source } = $props();
  const region = sourceState(source);
</script>
<p id="first">{region.current}</p>
<p id="second">{region.current}</p>
`;

/** Страница с видом над ячейкой, считающей подписки и отписки. */
const ENTRY_SOURCE = `
import { mount, unmount } from 'svelte';
import View from './source-state-probe.svelte';
import { ViewCell } from '${ROOT}/packages/web-ui/src/view/view-cell';

const cell = new ViewCell('раз');
const counts = { subscribed: 0, removed: 0 };
const source = {
  get: () => cell.get(),
  subscribe: (listener) => {
    counts.subscribed += 1;
    const stop = cell.subscribe(listener);
    return () => {
      counts.removed += 1;
      stop();
    };
  },
};
const app = mount(View, { target: document.body, props: { source } });
window.probe = {
  counts,
  set: (value) => cell.set(value),
  leave: () => unmount(app),
};
`;

const bundle = async (): Promise<string> => {
  const built = await Bun.build({
    entrypoints: [ENTRY],
    files: { [ENTRY]: ENTRY_SOURCE, [VIEW]: VIEW_SOURCE },
    target: 'browser',
    plugins: [
      {
        name: 'probe-view',
        setup: (builder) => {
          builder.onLoad({ filter: /source-state-probe\.svelte$/ }, () => ({
            contents: new SvelteBuild().compile(VIEW_SOURCE, VIEW),
            loader: 'js',
          }));
        },
      },
    ],
  });
  const [output] = built.outputs;
  if (output === undefined) throw new Error('сборка пуста');
  return output.text();
};

describe('sourceState', () => {
  test(
    'значение свежее, подписка одна на все чтения и снята после ухода вида',
    async () => {
      const script = await bundle();
      const server = Bun.serve({
        port: 0,
        fetch: (request) =>
          new URL(request.url).pathname === '/probe.js'
            ? new Response(script, {
                headers: { 'content-type': 'text/javascript' },
              })
            : new Response(
                '<!doctype html><meta charset="utf-8"><body><script type="module" src="/probe.js"></script>',
                { headers: { 'content-type': 'text/html; charset=utf-8' } },
              ),
      });
      stops.push(() => server.stop(true));
      const browser = await Browser.launch();
      stops.push(() => browser.close());
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${server.port}/`);
      const shown = () =>
        page.evaluate<string>(
          `[...document.querySelectorAll('p')].map((p) => p.textContent).join()`,
        );
      const counts = () =>
        page.evaluate<{ subscribed: number; removed: number }>(
          'window.probe.counts',
        );

      await page.waitFor('#second');
      expect(await shown()).toBe('раз,раз');
      expect(await counts()).toEqual({ subscribed: 1, removed: 0 });

      await page.evaluate(`window.probe.set('два')`);
      await page.waitUntil(
        `document.querySelector('#second').textContent === 'два'`,
      );
      expect(await shown()).toBe('два,два');
      expect(await counts()).toEqual({ subscribed: 1, removed: 0 });

      // Отписка `createSubscriber` — в микрозадаче после ухода эффектов.
      await page.evaluate(`window.probe.leave().then(() => {})`);
      expect(await counts()).toEqual({ subscribed: 1, removed: 1 });
    },
    SECONDS,
  );
});
