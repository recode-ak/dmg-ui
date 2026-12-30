import { describe, expect, it, spyOn } from 'bun:test';
import { join, resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { type PageInstallSpec, pageInstall } from './page-install';
import { themeScript } from './theme-script';

const tmp = useTempDir('page-install-');

const ICON = resolve(import.meta.dir, 'icon.png');

const SPEC: PageInstallSpec = {
  name: 'Задачи',
  icon: ICON,
  paper: { light: '#f8fbfa', dark: '#0a1410' },
  styles:
    ':root {\r\n  color-scheme: light dark;\r\n}\r\n.app-lost { gap: 0 }\n',
  words: { offline: 'Нет связи', opens: 'Откроется', retry: 'Повторить' },
};

const built = pageInstall(SPEC);
const theme = await themeScript();
const removal = pageInstall({ ...SPEC, worker: false });

const file = async (path: string, from = built) => {
  const found = (await from).files.get(path);
  if (found === undefined) throw new Error(`нет ${path}`);
  return found;
};

const sha = (text: string) =>
  `'sha256-${new Bun.CryptoHasher('sha256').update(text).digest('base64')}'`;

/** Значение `define` из собранного worker: строка с этим началом. */
const literal = (code: string, start: string): string => {
  const found = code.match(
    new RegExp(`(["'\`])(${start}(?:\\\\.|(?!\\1)[^\\\\])*)\\1`, 's'),
  );
  if (found === null) throw new Error(`нет строки ${start}`);
  return new Function(`return ${found[0]};`)() as string;
};

const lost = async (from = built) => {
  const code = String((await file('/_sw.js', from)).body);
  return {
    html: literal(code, '<!doctype html>'),
    policy: literal(code, 'default-src'),
  };
};

const between = (html: string, tag: string) =>
  html.split(`<${tag}>`)[1]?.split(`</${tag}>`)[0] ?? '';

describe('pageInstall — манифест и значки', () => {
  it('манифест целиком; значки нужных размеров под хешем исходника', async () => {
    const { headers, body } = await file('/_app.webmanifest');
    const manifest = JSON.parse(String(body));
    const [small, , large] = manifest.icons;

    expect(headers).toEqual({
      'Content-Type': 'application/manifest+json',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    const icon = (src: string, sizes: string, purpose: string) => ({
      src,
      sizes,
      type: 'image/png',
      purpose,
    });
    expect(manifest).toEqual({
      id: '/',
      start_url: '/',
      scope: '/',
      lang: 'ru',
      name: 'Задачи',
      short_name: 'Задачи',
      display: 'standalone',
      background_color: '#f8fbfa',
      theme_color: '#f8fbfa',
      icons: [
        icon(small.src, '192x192', 'any'),
        icon(small.src, '192x192', 'maskable'),
        icon(large.src, '512x512', 'any'),
        icon(large.src, '512x512', 'maskable'),
      ],
    });
    expect(small.src).toMatch(/^\/_icon-192-[0-9a-f]{8}\.png$/);
  });

  it('head: манифест, значки 192 и 180, цвет полос по теме', async () => {
    const { head, files } = await built;
    const icons = [...files.keys()].filter((path) =>
      path.startsWith('/_icon-'),
    );

    expect(icons).toHaveLength(3);
    for (const path of icons) {
      const { headers, body } = await file(path);
      const size = Number(path.split('-')[1]);
      const image = await new Bun.Image(
        body as Uint8Array<ArrayBuffer>,
      ).metadata();
      expect([image.width, image.height, image.format]).toEqual([
        size,
        size,
        'png',
      ]);
      expect(headers['Cache-Control']).toContain('immutable');
      expect(headers['Content-Type']).toBe('image/png');
    }
    const of = (size: number) =>
      icons.find((path) => path.startsWith(`/_icon-${size}-`));
    expect(head).toBe(
      `<link rel="manifest" href="/_app.webmanifest"><link rel="icon" href="${of(192)}"><link rel="apple-touch-icon" href="${of(180)}"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8fbfa" data-theme="light"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a1410" data-theme="dark">`,
    );
  });

  it.each([
    [
      'не 512×512',
      async (path: string) => {
        await new Bun.Image(await Bun.file(ICON).bytes())
          .resize(256, 256)
          .png()
          .write(path);
      },
    ],
    [
      'не PNG',
      async (path: string) => {
        await new Bun.Image(await Bun.file(ICON).bytes()).jpeg().write(path);
      },
    ],
    [
      'не картинка',
      async (path: string) => {
        await Bun.write(path, 'слова');
      },
    ],
    ['не файл', async () => {}],
  ])('значок %s — бросок с путём', async (_, make) => {
    const icon = join(tmp().path, 'icon.png');
    await make(icon);

    await expect(pageInstall({ ...SPEC, icon })).rejects.toThrow(
      `Значок — PNG 512×512: ${icon}`,
    );
  });
});

describe('pageInstall — worker', () => {
  it.each([
    ['worker', built],
    ['надгробие', removal],
  ])('%s: тот же адрес без хеша, не кэшируется', async (_, from) => {
    const { headers, body } = await file('/_sw.js', from);

    expect(headers).toEqual({
      'Content-Type': 'text/javascript; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    expect(String(body).length).toBeGreaterThan(50);
  });

  it('worker ничего не хранит и navigationPreload не включает', async () => {
    const code = String((await file('/_sw.js')).body);

    expect(code).toContain('respondWith');
    expect(code).not.toMatch(/\bcaches\b|navigationPreload|importScripts/);
  });

  it('надгробие снимает регистрацию и запросов не берёт', async () => {
    const code = String((await file('/_sw.js', removal)).body);

    expect(code).toContain('unregister');
    expect(code).toContain('skipWaiting');
    expect(code).not.toMatch(/fetch|respondWith|caches|reload|navigate/);
  });

  it('хеши в политике — от скрипта и стилей, как они лежат в HTML', async () => {
    const { html, policy } = await lost();

    expect(policy).toBe(
      `default-src 'none'; script-src ${sha(between(between(html, 'body'), 'script'))} ${theme.hash}; style-src ${sha(between(html, 'style'))}; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
    );
    expect(between(between(html, 'body'), 'script').length).toBeGreaterThan(
      100,
    );
    // Тема — тем же скриптом, что у страницы, и тоже в `head`.
    expect(between(html, 'head')).toContain(`<script>${theme.text}</script>`);
    expect(between(html, 'style')).toContain('.app-lost');
    // Разбор HTML переводы строк выравнивает: хеш от `\r` не сошёлся бы.
    expect(html).not.toContain('\r');
  });

  it('страница «Нет связи»: слова каркаса, чужой значок и файлы не нужны', async () => {
    const { html } = await lost();

    expect(html).toContain(
      '<main class="app-lost"><h1 class="dmg-say">Нет связи</h1><p class="dmg-sub">Откроется</p><button type="button" class="dmg-go">Повторить</button></main>',
    );
    expect(html).not.toMatch(/<link|<img|src=/);
  });

  it('имя и слова с `<` экранированы', async () => {
    const { html } = await lost(
      pageInstall({
        ...SPEC,
        name: '<b>&',
        words: { offline: '<i>', opens: '</p>', retry: '"' },
      }),
    );

    expect(html).toContain('<title>&lt;b&gt;&amp;</title>');
    expect(html).toContain('<h1 class="dmg-say">&lt;i&gt;</h1>');
    expect(html).toContain('<p class="dmg-sub">&lt;/p&gt;</p>');
  });

  it('цвета в <meta> экранированы', async () => {
    const paper = { light: '"><b>', dark: '&' };
    const { head } = await pageInstall({ ...SPEC, paper });

    expect(head).toContain('content="&quot;&gt;&lt;b&gt;"');
    expect(head).toContain('content="&amp;"');
  });

  it('сборка не удалась — бросок, а не пустой файл', async () => {
    const build = spyOn(Bun, 'build').mockResolvedValue({
      success: false,
      outputs: [],
      logs: [],
    });
    try {
      await expect(pageInstall(SPEC)).rejects.toThrow('Сборка worker');
    } finally {
      build.mockRestore();
    }
  });
});

/** Собранный `/_sw.js`, исполненный в поддельном окружении worker. */
const running = async () => {
  const code = String((await file('/_sw.js')).body);
  const calls: string[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const timers: { ms: number; run: () => void }[] = [];
  const scope = {
    skipWaiting: async () => {
      calls.push('skipWaiting');
    },
    clients: {
      claim: async () => {
        calls.push('claim');
      },
    },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
  };
  new Function('globalThis', 'fetch', 'setTimeout', code)(
    scope,
    () => new Promise<Response>(() => {}),
    (run: () => void, ms: number) => timers.push({ run, ms }),
  );
  const emit = (type: string, event: unknown = {}) =>
    listeners.get(type)?.(event);
  /** Открытие страницы; `undefined` — worker запрос не взял. */
  const open = (path: string) => {
    let answer: Promise<Response> | undefined;
    emit('fetch', {
      request: {
        method: 'GET',
        mode: 'navigate',
        destination: 'document',
        url: `http://example.test${path}`,
      },
      respondWith: (response: Promise<Response>) => {
        answer = response;
      },
    });
    return answer;
  };
  /** Подождать и отдать срок последнего таймера, исполнив его. */
  const expire = async () => {
    await new Promise((done) => setTimeout(done));
    const timer = timers.pop();
    timer?.run();
    return timer?.ms;
  };
  return { calls, emit, open, expire };
};

/** Ответ, если он пришёл; не пришёл — `undefined`, а не вечное ожидание. */
const soon = (answer: Promise<Response> | undefined) =>
  Promise.race([
    answer,
    new Promise<undefined>((done) => setTimeout(done, 100)),
  ]);

describe('pageInstall — собранный worker исполняется', () => {
  it('install — skipWaiting, activate — claim', async () => {
    const { calls, emit } = await running();
    const waited: Promise<unknown>[] = [];

    emit('install');
    emit('activate', {
      waitUntil: (work: Promise<unknown>) => waited.push(work),
    });

    expect(calls).toEqual(['skipWaiting', 'claim']);
    expect(waited).toHaveLength(1);
  });

  it('возврат входа не берёт', async () => {
    const { open } = await running();

    expect(open('/_back?code=1')).toBeUndefined();
  });

  it('сеть молчит 3 с — «Нет связи» с политикой', async () => {
    const { open, expire } = await running();

    const answer = open('/');

    expect(await expire()).toBe(3_000);
    const got = await soon(answer);
    expect(got?.status).toBe(503);
    expect(got?.headers.get('content-security-policy')).toStartWith(
      "default-src 'none'",
    );
  });

  it('после сообщения — ответ в порт и срок 30 с', async () => {
    const { emit, open, expire } = await running();
    const posted: unknown[] = [];

    emit('message', {
      ports: [{ postMessage: (message: unknown) => posted.push(message) }],
    });
    const answer = open('/');

    expect(posted).toEqual([null]);
    expect(await expire()).toBe(30_000);
    expect((await soon(answer))?.status).toBe(503);
  });
});
