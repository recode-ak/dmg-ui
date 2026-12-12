import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { PackageManifest } from './package-manifest';

// Состав поставки (заявка R-18): поле `files` в `package.json` — что уходит в
// архив пакета. Список берётся у `bun pm pack --dry-run`: он применяет `files`
// так же, как установка из архива. Установка из git (`git+ssh`) у Bun 1.4.4
// поле не применяет, поэтому тег стоит на коммите выпуска с деревом
// `bun pm pack` (D-132 `dmg-core`, D-UI-170): этот же список — и состав
// `node_modules/dmg-ui` у продукта. Его после установки сверяет smoke.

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

  it('тесты — только сквозные сценарии каналов, снимков нет (D-UI-170)', () => {
    const tests = files.filter(
      (path) => path.endsWith('.test.ts') || path.includes('/__snapshots__/'),
    );
    const story = /^packages\/[^/]+\/testing\/[^/]+-story\.test\.ts$/;

    expect(tests.filter((path) => !story.test(path))).toEqual([]);
    expect(tests).toContain(
      'packages/chat-ui/testing/conversation-story.test.ts',
    );
  });

  it('цели exports — в архиве', () => {
    const targets = Object.values(PackageManifest.read(ROOT).exports()).map(
      (target) => target.replace(/^\.\//, ''),
    );

    expect(targets.filter((target) => !files.includes(target))).toEqual([]);
  });
});
