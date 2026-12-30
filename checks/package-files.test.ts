import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { PackageManifest } from './package-manifest';

// Состав поставки (заявка R-18): поле `files` в `package.json` — что уходит в
// архив пакета. Список берётся у `bun pm pack --dry-run`: он применяет `files`
// так же, как установка из архива. Установка из git (`git+ssh`) у Bun 1.4.4
// поле не применяет, поэтому тег стоит на коммите выпуска с деревом
// `bun pm pack` (D-132 `dmg-core`, D-UI-170): этот же список — и состав
// `node_modules/dmg-ui` у продукта. Его после установки сверяет smoke.
// Глобы `files`: отрицание у Bun сильнее включения при любом порядке, поэтому
// образцы оставлены исключениями «кроме»: `!(example)` — учебный проект
// целиком; `!(*-story).test.ts` — все тесты, кроме сценариев; второе
// отрицание снимает сценарии глубже `packages/<пакет>/testing/` (`src/**`,
// вложенные каталоги). Сценарий прямо в `packages/<пакет>/` или `src/`
// глобы пропустят — его поймает этот тест.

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

  const top = [...new Set(files.map((path) => path.split('/')[0]))].sort();

  it('верхний уровень архива — только поставляемое', () => {
    expect(top).toEqual([
      'CHANGELOG.md',
      'LICENSE',
      'README.md',
      'docs',
      'llms.txt',
      'package.json',
      'packages',
    ]);
  });

  it('smoke сверяет установленное с тем же верхним уровнем', async () => {
    // Список состава в скрипте — литерал: новый файл поставки без него
    // роняет `smoke:release` уже на коммите релиза.
    const smoke = await Bun.file(
      resolve(ROOT, 'scripts/consumer-smoke.sh'),
    ).text();

    expect(smoke).toContain(`if [ "$TOP" != "${top.join(' ')}" ]; then`);
  });

  it('тесты и снимки — только учебного проекта и сценарии каналов (D-UI-170)', () => {
    const tests = files.filter(
      (path) => path.endsWith('.test.ts') || path.includes('/__snapshots__/'),
    );
    const sample =
      /^packages\/example\/|^packages\/[^/]+\/testing\/[^/]+-story\.test\.ts$/;

    expect(tests.filter((path) => !sample.test(path))).toEqual([]);
    // Образцы, которые называют гайды: без них ссылка у продукта пуста.
    expect(tests).toEqual(
      expect.arrayContaining([
        'packages/chat-ui/testing/conversation-story.test.ts',
        'packages/tg-bot/testing/telegram-community-story.test.ts',
        'packages/web-ui/testing/page-story.test.ts',
        'packages/example/src/frontend/profile/logic/check-profile/profile-summary.scode.test.ts',
        'packages/example/src/runners/dialog/example-dialog-views.test.ts',
        'packages/example/src/runners/dialog/__snapshots__/example-dialog-views.test.ts.snap',
      ]),
    );
  });

  it('шрифт примера пакет не везёт', () => {
    expect(
      files.filter(
        (path) => path.endsWith('.woff2') || path.includes('/client/fonts/'),
      ),
    ).toEqual([]);
  });

  it('цели exports — в архиве', () => {
    const targets = Object.values(PackageManifest.read(ROOT).exports()).map(
      (target) => target.replace(/^\.\//, ''),
    );

    expect(targets.filter((target) => !files.includes(target))).toEqual([]);
  });
});
