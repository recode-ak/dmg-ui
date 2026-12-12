import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { PackageManifest } from './package-manifest';

// Состав поставки (заявка R-18): поле `files` в `package.json` — что уходит в
// архив пакета. Список берётся у `bun pm pack --dry-run`: он применяет `files`
// так же, как установка из архива. Установка из git (`git+ssh`) у Bun 1.4.4
// поле не применяет и кладёт всё дерево тега — это вход отдельной работы
// платформы (поставка деревом выпуска), а не этого теста.

const ROOT = resolve(import.meta.dir, '..');

/** Пути файлов архива по выводу `bun pm pack --dry-run` («packed 1.1KB LICENSE»). */
const packed = (): readonly string[] => {
  const run = Bun.spawnSync(['bun', 'pm', 'pack', '--dry-run'], {
    cwd: ROOT,
    stdin: 'ignore',
  });
  expect(run.exitCode).toBe(0);
  return run.stdout
    .toString()
    .split('\n')
    .map((line) => /^packed \S+ (.+)$/.exec(line)?.[1])
    .filter((path): path is string => path !== undefined);
};

describe('Состав поставки — files в package.json (R-18)', () => {
  const files = packed();

  it('верхний уровень архива — только поставляемое', () => {
    const top = [...new Set(files.map((path) => path.split('/')[0]))].sort();

    expect(top).toEqual([
      'LICENSE',
      'README.md',
      'docs',
      'llms.txt',
      'package.json',
      'packages',
    ]);
  });

  it('тестов и снимков тестов в архиве нет', () => {
    const tests = files.filter(
      (path) => path.endsWith('.test.ts') || path.includes('/__snapshots__/'),
    );

    expect(tests).toEqual([]);
  });

  it('цели exports — в архиве', () => {
    const targets = Object.values(PackageManifest.read(ROOT).exports()).map(
      (target) => target.replace(/^\.\//, ''),
    );

    expect(targets.filter((target) => !files.includes(target))).toEqual([]);
  });
});
