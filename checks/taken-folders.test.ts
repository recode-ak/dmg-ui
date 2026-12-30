import { describe, expect, it } from 'bun:test';
import { posix, resolve } from 'node:path';
import { SCREEN_WORDS } from '../packages/example/src/frontend/web-app-kit/screen-texts.const';
import { ModuleSpecifiers } from './module-specifiers';
import { SourceTree } from './source-tree';

// Папки учебного проекта, которые продукт берёт файлами и не правит. Чужое им
// — только пакет и соседи: иначе `cp` однажды перестанет собираться.

const ROOT = resolve(import.meta.dir, '..');
const SRC = 'packages/example/src';

/** Пакет и фреймворк вида. */
const PACKAGES = /^(dmg-ui(\/.+)?|svelte(\/.+)?)$/;

const KIT = `${SRC}/frontend/web-app-kit`;

/**
 * Виды кита для модулей без фреймворка и на React. Продукт на Svelte их не
 * берёт: гайд велит удалить эти папки, поэтому взятое на них не опирается.
 */
const LEFT_BEHIND = [
  {
    dir: `${KIT}/plain`,
    packages: PACKAGES,
    has: ['plain-draw.ts', 'plain-module.ts'],
  },
  {
    dir: `${KIT}/react`,
    packages: /^(dmg-ui(\/.+)?|react|react-dom\/client)$/,
    has: ['react-module.ts'],
  },
];

const TAKEN = [
  {
    dir: `${SRC}/runners/web-app/page-kit`,
    also: [`${SRC}/frontend/web-app-kit/screen-model`],
    // Пустая или переехавшая папка не проходит молча.
    has: ['page-start.ts', 'module-entries.ts', 'PageFrame.svelte'],
    removed: [] as string[],
  },
  {
    dir: `${SRC}/runners/web-app/page-leave`,
    also: [] as string[],
    packages: /^(dmg-ui(\/.+)?|valibot)$/,
    has: ['who-am-i.ts', 'leave-mark.ts', 'leave-paths.const.ts'],
    removed: [] as string[],
  },
  {
    dir: `${SRC}/runners/web-app/sign-in`,
    also: [] as string[],
    packages: /^(valibot|bun:sqlite|node:fs)$/,
    has: [
      'person-passes.ts',
      'open-sockets.ts',
      'own-place.ts',
      'id-token.ts',
      'telegram-keys.ts',
      'attempt.ts',
      'telegram-entry.ts',
      'sign-in-words.const.ts',
    ],
    removed: [] as string[],
  },
  {
    dir: KIT,
    also: [] as string[],
    has: ['screen-model.ts', 'ScreenView.svelte'],
    removed: LEFT_BEHIND.map(({ dir }) => dir),
  },
];

const sources = (dir: string) =>
  SourceTree.read(ROOT, dir, ['.ts', '.svelte']).filter(
    (file) => !file.path.endsWith('.test.ts'),
  );

const within = (path: string, dir: string) => path.startsWith(`${dir}/`);

/** Импорты файла, не прошедшие `allowed`: соседний путь — уже от корня. */
const foreign = (
  files: ReturnType<typeof sources>,
  allowed: (target: string) => boolean,
  packages: RegExp,
) =>
  files.flatMap((file) =>
    new ModuleSpecifiers(file)
      .list()
      .filter(({ specifier }) =>
        specifier.startsWith('.')
          ? !allowed(posix.join(posix.dirname(file.path), specifier))
          : !packages.test(specifier),
      )
      .map(({ specifier, line }) => `${file.path}:${line} ${specifier}`),
  );

const names = (dir: string, files: ReturnType<typeof sources>) =>
  files.map((file) => posix.relative(dir, file.path));

describe('взятое файлами не знает примера', () => {
  for (const { dir, also, has, removed, packages = PACKAGES } of TAKEN) {
    const kept = (path: string) =>
      !removed.some((folder) => within(path, folder));
    const files = sources(dir).filter((file) => kept(file.path));

    it(`${dir}: только соседи и пакет`, () => {
      expect(names(dir, files)).toEqual(expect.arrayContaining(has));
      expect(
        foreign(
          files,
          (target) =>
            (within(target, dir) && kept(target)) || also.includes(target),
          packages,
        ),
      ).toEqual([]);
    });
  }

  it('слова кита — только те, что говорит он сам: чужих продукт не берёт', () => {
    const said = sources(KIT)
      .map((file) => file.text)
      .join('\n');

    expect(
      Object.keys(SCREEN_WORDS).filter(
        (word) => !new RegExp(`SCREEN_WORDS\\.${word}\\b`).test(said),
      ),
    ).toEqual([]);
  });

  it('в ките нет подпапки без своего правила', () => {
    const nested = sources(KIT)
      .map((file) => posix.dirname(file.path))
      .filter((folder) => folder !== KIT);

    expect([...new Set(nested)].toSorted()).toEqual(
      LEFT_BEHIND.map(({ dir }) => dir),
    );
  });

  for (const { dir, packages, has } of LEFT_BEHIND) {
    const files = sources(dir);

    it(`${dir}: соседи, кит и свой пакет`, () => {
      expect(names(dir, files)).toEqual(expect.arrayContaining(has));
      expect(foreign(files, (target) => within(target, KIT), packages)).toEqual(
        [],
      );
    });
  }
});
