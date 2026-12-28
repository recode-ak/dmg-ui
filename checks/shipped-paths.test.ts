import { describe, expect, it } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { ShippedPathChecker } from './shipped-paths';
import { SourceFile } from './source-tree';
import { TextTree } from './text-tree';

const ROOT = resolve(import.meta.dir, '..');
const LEAF = 'docs/guides/leaf.md';
const tmp = useTempDir('shipped-paths-');

/** Временный репо с одним тестом и проверка листа из строк `lines`. */
const check = (...lines: string[]) => {
  const dir = tmp();
  const file = dir.file('acceptance/support/a.test.ts');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  const leaf = SourceFile.of(LEAF, lines.join('\n'));
  return new ShippedPathChecker(dir.path)
    .check(leaf)
    .map((v) => `${v.line}: ${v.text}`);
};

describe('ShippedPathChecker', () => {
  it('существующие файл, каталог и файл со строками — без нарушений', () => {
    expect(
      check(
        '`acceptance/support/a.test.ts`, `acceptance/support/`, `acceptance/support`',
        '`acceptance/support/a.test.ts:3` и `acceptance/support/a.test.ts:3-7`',
      ),
    ).toEqual([]);
  });

  it.each(['packages', 'acceptance', 'browser', 'checks'])(
    'несуществующий путь под %s/ — нарушение с номером строки',
    (top) => {
      expect(check('Текст.', `Тест — \`${top}/none.test.ts\`.`)).toEqual([
        `2: ${top}/none.test.ts: нет такого файла или каталога`,
      ]);
    },
  );

  it.each([
    'packages/<имя>/',
    'packages/*',
    'packages/…',
    'packages/{chat-ui,tg-bot}/src',
    'packages/example/.trace/',
    'scripts/dev-clock.ts',
    'app/none.ts',
    'bun test checks/none.test.ts',
  ])('«%s» — шаблон, каталог запуска или путь продукта', (code) => {
    expect(check(`\`${code}\``)).toEqual([]);
  });
});

describe('поставляемые листы репо', () => {
  /** История (решения, журнал выпусков): запись называет файл, каким он был на своей версии. */
  const HISTORY = new Set(['docs/decisions.md', 'CHANGELOG.md']);

  it('пути кодом в packages/, acceptance/, browser/, checks/ ведут на то, что есть', () => {
    const leaves = [
      ...TextTree.read(ROOT, 'docs', ['.md']),
      ...TextTree.read(ROOT, 'packages', ['.md']),
      ...['README.md', 'llms.txt', 'CHANGELOG.md'].flatMap(
        (path) => TextTree.file(ROOT, path) ?? [],
      ),
    ].filter((leaf) => !HISTORY.has(leaf.path));
    const checker = new ShippedPathChecker(ROOT);
    const found = leaves.flatMap((leaf) => checker.check(leaf));
    expect(found.map((v) => `${v.file}:${v.line} ${v.text}`)).toEqual([]);
  });
});
