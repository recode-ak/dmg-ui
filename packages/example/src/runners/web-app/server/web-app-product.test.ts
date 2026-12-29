import { describe, expect, it } from 'bun:test';
import { WEB_APP_PRODUCT } from './web-app-product';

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
});
