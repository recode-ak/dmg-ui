import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile } from 'svelte/compiler';

/** Компоненты для сервера: разметка строкой, без DOM. */
const svelteForServer: Bun.BunPlugin = {
  name: 'svelte-server',
  setup: (builder) => {
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
      contents: compile(await Bun.file(path).text(), {
        filename: path,
        generate: 'server',
        css: 'external',
        runes: true,
      }).js.code,
      loader: 'js',
    }));
  },
};

export type SvelteRender<M> = M & {
  /** Разметка компонента с этими пропсами. */
  render(props: object): string;
};

/**
 * Компонент, собранный для отрисовки на сервере: для тестов разметки. `also` —
 * модули, чьи имена нужны той же копии, что у компонента (общая память).
 */
export const svelteRender = async <M = object>(
  component: string,
  also: readonly string[] = [],
): Promise<SvelteRender<M>> => {
  const dir = await mkdtemp(join(tmpdir(), 'example-svelte-render-'));
  const entry = `${component}.ssr.js`;
  const code = [
    `import { render as draw } from 'svelte/server';`,
    `import View from ${JSON.stringify(component)};`,
    ...also.map((path) => `export * from ${JSON.stringify(path)};`),
    'export const render = (props) => draw(View, { props }).body;',
  ].join('\n');
  try {
    const built = await Bun.build({
      entrypoints: [entry],
      files: { [entry]: code },
      plugins: [svelteForServer],
      target: 'bun',
    });
    const [output] = built.outputs;
    if (output === undefined) throw new Error(built.logs.join('\n'));
    const file = join(dir, 'view.js');
    await Bun.write(file, output);
    return (await import(file)) as SvelteRender<M>;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
