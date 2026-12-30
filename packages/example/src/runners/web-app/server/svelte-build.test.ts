import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { SvelteBuild } from './svelte-build';

const tmp = useTempDir('svelte-build-');

/** Сборка файлов из временного каталога плагином; `svelte` — снаружи. */
const bundled = async (files: Readonly<Record<string, string>>) => {
  const root = tmp().path;
  for (const [name, text] of Object.entries(files)) {
    await Bun.write(join(root, name), text);
  }
  const build = new SvelteBuild();
  const built = await Bun.build({
    entrypoints: [join(root, 'entry.ts')],
    target: 'browser',
    external: ['svelte', 'svelte/*'],
    plugins: [build.plugin()],
  });
  const code = await built.outputs[0]?.text();
  return { code: code ?? '', styles: build.styles() };
};

const COUNTER = `type Step = { readonly by: number };
export class Counter {
  value = $state<number>(0);
  add({ by }: Step): void {
    this.value += by;
  }
}
`;

describe('SvelteBuild — плагин сборки', () => {
  it('руны в .svelte.ts с типами компилируются', async () => {
    const { code } = await bundled({
      'entry.ts': "export { Counter } from './counter.svelte';",
      'counter.svelte.ts': COUNTER,
    });

    expect(code).not.toContain('$state(');
    expect(code).toContain('svelte/internal/client');
  });

  it('компонент .svelte рядом собирается вместе со стилями', async () => {
    const { code, styles } = await bundled({
      'entry.ts': "export { default } from './View.svelte';",
      'View.svelte':
        '<script lang="ts">import { Counter } from "./counter.svelte"; const c = new Counter();</script><p>{c.value}</p><style>p { color: red }</style>',
      'counter.svelte.ts': COUNTER,
    });

    expect(code).not.toContain('$state(');
    expect(code).toContain('<p class="svelte-');
    expect(styles).toContain('color: red');
  });
});

describe('SvelteBuild — компиляция .svelte в сборке клиента', () => {
  it('код компонента — модуль, стили копятся отдельно', () => {
    const build = new SvelteBuild();

    const code = build.compile(
      '<script lang="ts">const a: string = "x";</script><p>{a}</p><style>p { color: red }</style>',
      '/x/View.svelte',
    );

    expect(code).toContain('svelte/internal/client');
    expect(build.styles()).toContain('color: red');
  });

  it('компонент без стилей ничего не добавляет', () => {
    const build = new SvelteBuild();

    build.compile('<p>x</p>', '/x/View.svelte');

    expect(build.styles()).toBe('');
  });
});
