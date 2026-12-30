import { describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { pageAssets } from './page-assets';

// Наименьший клиент собирается сборкой, которую продукт берёт файлом.

const MODULES = [
  'todo',
  'users',
  'profile',
  'announcements',
  'faulty',
  'missing',
];

const tmp = useTempDir('page-assets-');

/** Сборка из своих файлов: вход с ленивым модулем, лист и шрифт. */
const own = async (
  change: { lazy?: string; sheet?: string; font?: string } = {},
) => {
  const at = (name: string) => join(tmp().path, name);
  await Bun.write(
    at('main.ts'),
    "void import('./lazy').then(({ word }) => console.log(word));\n",
  );
  await Bun.write(
    at('lazy.ts'),
    `export const word = ${JSON.stringify(change.lazy ?? 'раз')};\n`,
  );
  await Bun.write(
    at('own.css'),
    `@font-face { src: url("/_fonts/own.woff2"); }\n${change.sheet ?? ''}`,
  );
  await Bun.write(at('own.woff2'), change.font ?? 'шрифт');
  return pageAssets({
    entry: at('main.ts'),
    sheets: [at('own.css')],
    fonts: [at('own.woff2')],
  });
};

const chunkPaths = (paths: Iterable<string>) =>
  [...paths].filter((path) => path.startsWith('/_chunk-'));

describe('pageAssets — имена по содержимому', () => {
  it('вход, стили, куски и шрифт — в files, каждый надолго', async () => {
    const { entry, sheet, styles, files } = await own();

    expect(entry).toMatch(/^\/_app-[0-9a-z]+\.js$/);
    expect(sheet).toMatch(/^\/_app-[0-9a-f]{8}\.css$/);
    expect(files.get(sheet)?.body).toBe(styles);
    expect(chunkPaths(files.keys()).length).toBeGreaterThan(0);
    expect(files.has(entry)).toBe(true);
    for (const { headers } of files.values()) {
      expect(headers['Cache-Control']).toContain('immutable');
    }
  });

  it('шрифт отдан, и в стилях его новый адрес', async () => {
    const { styles, files } = await own();
    const [path = ''] = [...files.keys()].filter((key) =>
      key.startsWith('/_fonts/'),
    );

    expect(path).toMatch(/^\/_fonts\/[0-9a-f]{8}-own\.woff2$/);
    expect(files.get(path)?.headers['Content-Type']).toBe('font/woff2');
    expect(styles).toContain(`url("${path}")`);
  });

  it('правка модуля меняет имя его куска и входа, стили прежние', async () => {
    const before = await own();
    const after = await own({ lazy: 'два' });

    expect(chunkPaths(after.files.keys())).not.toEqual(
      chunkPaths(before.files.keys()),
    );
    expect(after.entry).not.toBe(before.entry);
    expect(after.sheet).toBe(before.sheet);
  });

  it('под прежним именем не бывает другого содержимого', async () => {
    // Цепочка кусков до общего кода во входе: имя, взятое на год, не должно
    // достаться коду, который тянет уже другой вход.
    const build = async (word: string) => {
      const at = (name: string) => join(tmp().path, name);
      const sources = {
        'base.ts': "export const base = { s: 'общее' };\n",
        'deep.ts':
          "import { base } from './base';\nexport const deep = () => base.s;\n",
        'first.ts':
          "import { deep } from './deep';\nexport const one = () => deep() + 1;\n",
        'second.ts':
          "import { deep } from './deep';\nexport const two = () => deep() + 2;\n",
        'third.ts':
          "import { one } from './first';\nexport const three = () => one() + 3;\n",
        'main.ts': `import { base } from './base';\nconsole.log('${word}', base);\nvoid import('./first');\nvoid import('./second');\nvoid import('./third');\n`,
      };
      for (const [name, text] of Object.entries(sources)) {
        await Bun.write(at(name), text);
      }
      return pageAssets({ entry: at('main.ts'), sheets: [] });
    };
    const before = await build('раз');
    const after = await build('два');

    expect(after.entry).not.toBe(before.entry);
    for (const [path, { body }] of before.files) {
      const next = after.files.get(path);
      if (next !== undefined) expect(next.body).toEqual(body);
    }
  });

  it('правка стилей меняет только имя листа', async () => {
    const before = await own();
    const after = await own({ sheet: '.a { color: red; }' });

    expect(after.sheet).not.toBe(before.sheet);
    expect(after.entry).toBe(before.entry);
    expect(chunkPaths(after.files.keys())).toEqual(
      chunkPaths(before.files.keys()),
    );
  });
});

describe('smallest — наименьший клиент', () => {
  it('сборка: каждый модуль — своим куском, /_me не спрашивают', async () => {
    const { entry, files } = await pageAssets({
      entry: resolve(import.meta.dir, '../smallest/main.ts'),
      sheets: [resolve(import.meta.dir, '../page-kit/page.css')],
    });
    const texts = [...files].map(([path, { body }]) => [path, String(body)]);
    const chunks = texts.filter(
      ([path = '']) => path.endsWith('.js') && path !== entry,
    ) as [string, string][];
    const all = texts.map(([, text]) => text).join('\n');

    expect(all).not.toContain('/_me');
    // Манифест пакета отбрасывает только сборщик: адреса репозитория нет.
    expect(all).not.toContain('recode-ak/dmg-ui');
    expect(all).toContain('/_socket');
    // Кусок раздела отдаёт наружу его `<раздел>Module` — по нему и виден.
    const chunkOf = (name: string) =>
      [...chunks]
        .filter(([, text]) =>
          new RegExp(`export\\{[^}]*\\bas ${name}\\b`).test(text),
        )
        .map(([path]) => path);
    const own = MODULES.map((name) => chunkOf(`${name}Module`));
    expect(own.map((found) => found.length)).toEqual(MODULES.map(() => 1));
    expect(new Set(own.flat()).size).toBe(MODULES.length);
  });
});
