import { afterEach, describe, expect, test } from 'bun:test';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { PeopleTokens } from './people-tokens';
import { PAGES_PRODUCT } from './web-product';
import { WebServer } from './web-server';
import type { WebProduct } from './web-server.types';

// Сервер с чужим продуктом: куски сборки, кусок «через раз» и меню оболочки.
// Без продукта — прежний раннер: это держит `web-server.test.ts`.

const tmp = useTempDir('web-server-product-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const product: WebProduct = {
  ...PAGES_PRODUCT,
  links: [],
  assets: async () => ({
    code: 'entry',
    styles: '.a{}',
    chunks: [
      { path: '_c-one.js', code: 'one', flaky: false },
      { path: '_c-two.js', code: 'two', flaky: true },
    ],
  }),
};

const start = async () => {
  const server = await WebServer.start({
    port: 0,
    dataDir: tmp().path,
    delayMs: 0,
    logger: new MemoryLogger(),
    product,
  });
  stops.push(() => server.stop());
  const tokens = await PeopleTokens.open(tmp().path);
  const get = (path: string, person?: 'anna' | 'boris') =>
    fetch(`http://127.0.0.1:${server.port}${path}`, {
      headers:
        person === undefined
          ? {}
          : { cookie: `example_pass=${tokens.tokenOf(person)}` },
    });
  return { get };
};

describe('WebServer с продуктом', () => {
  test('входной файл, стили и куски — из сборки продукта', async () => {
    const { get } = await start();

    expect(await (await get('/_app.js')).text()).toBe('entry');
    expect(await (await get('/_app.css')).text()).toBe('.a{}');
    const chunk = await get('/_c-one.js');
    expect(await chunk.text()).toBe('one');
    expect(chunk.headers.get('content-type')).toContain('text/javascript');
    expect((await get('/_c-none.js')).status).toBe(404);
  });

  test('кусок «через раз»: 503, затем код — по счётчику на пропуск', async () => {
    const { get } = await start();
    const statuses = async (person: 'anna' | 'boris') =>
      (await get('/_c-two.js', person)).status;

    expect(await statuses('anna')).toBe(503);
    expect(await statuses('boris')).toBe(503);
    expect(await statuses('anna')).toBe(200);
    expect(await statuses('anna')).toBe(503);
  });

  test('меню оболочки — из продукта', async () => {
    const { get } = await start();

    const html = await (await get('/', 'anna')).text();

    expect(html).toContain('<nav class="example-nav"></nav>');
  });
});
