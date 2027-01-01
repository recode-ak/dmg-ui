import { describe, expect, it, spyOn } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { serveSmallestStand } from '../../web/server/smallest-stand';
import { pageAssets } from './page-assets';
import { codeVersion, type PageBuild, readPage, writePage } from './page-build';
import { pageInstall } from './page-install';

const tmp = useTempDir('page-build-');

const at = (path: string) => resolve(import.meta.dir, path);

const assets = await pageAssets({
  entry: at('../client/main.ts'),
  sheets: [at('../page-kit/page.css'), at('../client/app.css')],
  fonts: ['latin', 'cyrillic', 'cyrillic-ext'].map((subset) =>
    at(`../client/fonts/onest-${subset}-wght-normal.woff2`),
  ),
});
const built: PageBuild = {
  assets,
  install: await pageInstall({
    name: 'Задачи',
    icon: at('icon.png'),
    paper: { light: '#f8fbfa', dark: '#0a1410' },
    styles: assets.styles,
    words: { offline: 'Нет связи', opens: 'Откроется', retry: 'Повторить' },
  }),
};

const files = ({ assets, install }: PageBuild) => [
  ...assets.files,
  ...(install?.files ?? []),
];

describe('writePage и readPage', () => {
  it('прочитанное равно собранному: пути, тела и заголовки', async () => {
    const dir = join(tmp().path, 'dist/page');
    await writePage(dir, 'v1', built);
    const read = await readPage(dir, 'v1');

    expect(read).toEqual(built);
    expect(files(read).map(([path]) => path)).toEqual(
      files(built).map(([path]) => path),
    );
    for (const [index, [, { body }]] of files(read).entries()) {
      const source = files(built)[index]?.[1].body ?? '';
      expect(typeof body).toBe(typeof source);
      expect(Buffer.from(body).equals(Buffer.from(source))).toBe(true);
    }
  });

  it('без установки поля install нет', async () => {
    await writePage(tmp().path, 'v1', { assets });
    const read = await readPage(tmp().path, 'v1');

    expect('install' in read).toBe(false);
    expect(read).toEqual({ assets });
  });

  it('servePage на прочитанном отдаёт вход, лист, шрифт и манифест теми же байтами', async () => {
    await writePage(tmp().path, 'v1', built);
    const server = await serveSmallestStand({
      ...(await readPage(tmp().path, 'v1')),
      dataDir: join(tmp().path, 'data'),
      person: EXAMPLE_PEOPLE[0]?.uuid ?? '',
      passes: {
        cookie: 'example_pass',
        person: async () => undefined,
        issue: async () => undefined,
      },
      port: 0,
      logger: new MemoryLogger(),
    });
    const font = [...assets.files.keys()].find((path) =>
      path.startsWith('/_fonts/'),
    );
    const paths = [assets.entry, assets.sheet, font, '/_app.webmanifest'];
    const sources = new Map(files(built));
    try {
      for (const path of paths) {
        const source = sources.get(path ?? '');
        const sent = await fetch(`${server.origins[0]}${path}`);

        expect(sent.status).toBe(200);
        expect(
          Buffer.from(await sent.bytes()).equals(
            Buffer.from(source?.body ?? ''),
          ),
        ).toBe(true);
        for (const [name, value] of Object.entries(source?.headers ?? {})) {
          expect(sent.headers.get(name)).toBe(value);
        }
      }
    } finally {
      await server.stop();
    }
  });

  it('нет каталога или файла этой версии — отказ с путём, сборка не начинается', async () => {
    const build = spyOn(Bun, 'build');
    try {
      const none = join(tmp().path, 'none');
      await expect(readPage(none, 'v1')).rejects.toThrow(
        `Нет готовой сборки: ${join(none, 'v1.json')}`,
      );
      await writePage(tmp().path, 'v1', { assets });
      await expect(readPage(tmp().path, 'v2')).rejects.toThrow(
        `Нет готовой сборки: ${join(tmp().path, 'v2.json')}`,
      );
      expect(build).not.toHaveBeenCalled();
    } finally {
      build.mockRestore();
    }
  });

  it('обрезанный, изменённый на байт и пустой файл — отказ с путём', async () => {
    await writePage(tmp().path, 'v1', { assets });
    const path = join(tmp().path, 'v1.json');
    const whole = await Bun.file(path).bytes();
    const changed = (index: number) => {
      const copy = whole.slice();
      copy[index] = copy[index] === 0x61 ? 0x62 : 0x61;
      return copy;
    };
    const spoiled = [
      whole.slice(0, -1),
      whole.slice(0, whole.length >> 1),
      // Первая строка без перевода строки.
      whole.slice(0, 64),
      changed(0),
      changed(whole.length >> 1),
      changed(whole.length - 1),
      new Uint8Array(),
    ];

    for (const bytes of spoiled) {
      await Bun.write(path, bytes);
      await expect(readPage(tmp().path, 'v1')).rejects.toThrow(
        `Готовая сборка испорчена: ${path}`,
      );
    }
  });

  it('негодная версия — отказ до обращения к диску', async () => {
    const dir = join(tmp().path, 'page');
    for (const version of ['', '../x', 'a b', 'a/b', undefined]) {
      const bad = version as string;
      await expect(writePage(dir, bad, { assets })).rejects.toThrow(
        'Версия сборки',
      );
      await expect(readPage(dir, bad)).rejects.toThrow('Версия сборки');
    }
    expect(await readdir(tmp().path)).toEqual([]);
  });

  it('запись поверх той же версии и две сразу: файл цел, временных нет', async () => {
    const dir = tmp().path;
    await writePage(dir, 'v1.0_a-b', built);
    await writePage(dir, 'v1.0_a-b', { assets });
    expect(await readPage(dir, 'v1.0_a-b')).toEqual({ assets });

    await Promise.all([
      writePage(dir, 'v1.0_a-b', built),
      writePage(dir, 'v1.0_a-b', { assets }),
    ]);

    expect((await readPage(dir, 'v1.0_a-b')).assets).toEqual(assets);
    expect(await readdir(dir)).toEqual(['v1.0_a-b.json']);
  });

  it('сбой записи: прежний файл цел, временного не осталось', async () => {
    const dir = tmp().path;
    await writePage(dir, 'v1', { assets });
    const write = Bun.write;
    const torn = spyOn(Bun, 'write').mockImplementation((async (
      path: string,
    ) => {
      await write(path, 'половина');
      throw new Error('место кончилось');
    }) as unknown as typeof Bun.write);
    try {
      await expect(writePage(dir, 'v1', built)).rejects.toThrow(
        'место кончилось',
      );
    } finally {
      torn.mockRestore();
    }

    expect(await readdir(dir)).toEqual(['v1.json']);
    expect(await readPage(dir, 'v1')).toEqual({ assets });
  });

  it('подмена не вышла — временного не осталось', async () => {
    const dir = tmp().path;
    // На месте файла сборки каталог: `rename` поверх него не проходит.
    await Bun.write(join(dir, 'v1.json/held'), '');

    await expect(writePage(dir, 'v1', { assets })).rejects.toThrow();
    expect(await readdir(dir)).toEqual(['v1.json']);
  });
});

/** Запуск в отдельном процессе: вывод и код выхода. */
const run = async (cmd: string[], cwd: string) => {
  const child = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  return { stdout: stdout.trim(), stderr: stderr.trim(), code };
};

describe('codeVersion', () => {
  it('коммит копии, из которой запущен процесс', async () => {
    const head = await run(['git', 'rev-parse', 'HEAD'], process.cwd());

    expect(await codeVersion()).toBe(head.stdout);
    expect(head.stdout).toMatch(/^[0-9a-f]{40}$/);
  });

  it('вне репозитория — бросок', async () => {
    const script = `import { codeVersion } from ${JSON.stringify(at('page-build.ts'))};
await codeVersion().then(console.log, (error) => console.log(String(error)));`;

    const { stdout } = await run([process.execPath, '-e', script], tmp().path);

    expect(stdout).toContain('codeVersion: git rev-parse HEAD не вышел');
  });
});

describe('сервер на готовой сборке — отдельным процессом', () => {
  it('негодная сборка и занятый порт только бросают; компилятор Svelte не загружен', async () => {
    const dir = join(tmp().path, 'page');
    await writePage(dir, 'v1', built);

    const { stdout, stderr, code } = await run(
      [
        process.execPath,
        at('page-build.fixture.ts'),
        join(tmp().path, 'data'),
        dir,
        'v1',
      ],
      process.cwd(),
    );

    expect({ stderr, code }).toEqual({ stderr: '', code: 0 });
    const seen = JSON.parse(stdout);
    expect(seen.missing).toContain('Нет готовой сборки');
    expect(seen.taken).toContain('in use');
    expect(seen).toMatchObject({ status: 200, compiler: 0 });
  }, 20_000);
});
