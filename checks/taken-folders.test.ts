import { describe, expect, it } from 'bun:test';
import { posix, resolve } from 'node:path';
import { ModuleSpecifiers } from './module-specifiers';
import { SourceTree } from './source-tree';

// Папки учебного проекта, которые продукт берёт файлами и не правит. Чужое им
// — только пакет и соседи: иначе `cp` однажды перестанет собираться.

const ROOT = resolve(import.meta.dir, '..');
const SRC = 'packages/example/src';

/** Пакет и фреймворк вида. */
const PACKAGES = /^(dmg-ui(\/.+)?|svelte(\/.+)?)$/;

const TAKEN = [
  {
    dir: `${SRC}/runners/web-app/page-kit`,
    also: [`${SRC}/frontend/web-app-kit/screen-model`],
    // Пустая или переехавшая папка не проходит молча.
    has: ['page-start.ts', 'module-entries.ts', 'PageFrame.svelte'],
    skip: [] as string[],
  },
  {
    dir: `${SRC}/frontend/web-app-kit`,
    also: [] as string[],
    has: ['screen-model.ts', 'ScreenView.svelte'],
    // Адаптер React берёт только продукт на React; в свою папку он уедет
    // вместе с разрезом кита.
    skip: ['react-module.ts'],
  },
];

describe('взятое файлами не знает примера', () => {
  for (const { dir, also, has, skip } of TAKEN) {
    const files = SourceTree.read(ROOT, dir, ['.ts', '.svelte']).filter(
      (file) =>
        !file.path.endsWith('.test.ts') &&
        !skip.includes(posix.relative(dir, file.path)),
    );

    it(`${dir}: только соседи и пакет`, () => {
      const names = files.map((file) => posix.relative(dir, file.path));
      expect(names).toEqual(expect.arrayContaining(has));

      const foreign = files.flatMap((file) =>
        new ModuleSpecifiers(file)
          .list()
          .filter(({ specifier }) => {
            if (!specifier.startsWith('.')) return !PACKAGES.test(specifier);
            const target = posix.join(posix.dirname(file.path), specifier);
            return !target.startsWith(`${dir}/`) && !also.includes(target);
          })
          .map(({ specifier, line }) => `${file.path}:${line} ${specifier}`),
      );

      expect(foreign).toEqual([]);
    });
  }
});
