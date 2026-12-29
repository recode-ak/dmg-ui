import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { ClientBundle } from '../../web/server/client-bundle';
import { SvelteBuild } from './svelte-build';
import { WEB_APP_PRODUCT } from './web-app-product';

/** Статический импорт соседнего куска в собранном коде. */
const STATIC_IMPORT = /(?:from|import)\s*"\.\/(_c-[a-z0-9]+\.js)"/g;

describe('WEB_APP_PRODUCT — сборка web-приложения', () => {
  it('раздел — свой кусок, «через раз» только кусок missing', async () => {
    const assets = await WEB_APP_PRODUCT.assets();
    const chunks = assets.chunks ?? [];

    expect(chunks.length).toBeGreaterThan(5);
    expect(assets.code).toContain('_c-');
    expect(chunks.filter((chunk) => chunk.flaky)).toHaveLength(1);
    expect(chunks.find((chunk) => chunk.flaky)?.code).toContain(
      'Код раздела приехал.',
    );
  });

  // Отказ куска с кодом экранов оставил бы область пустой, а «Повторить» было
  // бы некому показать: код приезжает вместе с входом.
  it('код экранов — во входном куске или в тех, что он берёт статически', async () => {
    const bundle = await ClientBundle.build({
      entry: resolve(import.meta.dir, '../client/main.ts'),
      split: { plugins: [new SvelteBuild().plugin()] },
    });
    const chunks = bundle.chunks ?? [];
    const taken = new Set(
      [...bundle.code.matchAll(STATIC_IMPORT)].map((found) => found[1]),
    );
    const lazy = chunks
      .filter(({ path }) => path !== '_app.js' && !taken.has(path))
      .flatMap(({ inputs }) => inputs)
      .filter((input) => /\.[spn]code\.ts$/.test(input));

    expect(chunks.flatMap(({ inputs }) => inputs)).toContainEqual(
      expect.stringMatching(/\.scode\.ts$/),
    );
    expect(lazy).toEqual([]);
  });
});
