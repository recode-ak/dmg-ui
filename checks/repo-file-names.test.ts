import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { UiFileNames, type UiNamesLayout } from 'dmg-ui/testing';
import { SourceTree } from './source-tree';
import type { Violation } from './violation.types';

// Гейт NM-01 (D-UI-112, D-UI-119) на дереве репо: имена и раскладка файлов UI.
// Учебный проект — по зонам своей раскладки (описание, код и каналы модулей, kit,
// раннеры); остальной код — `others`, тесты всех каталогов — `tests`. Имя и суффикс
// проверяются везде, место — в зонах проекта.

const ROOT = resolve(import.meta.dir, '..');

/** Учебный проект: шаблоны `{m}` зон лежат под ним, `SourceTree` их не читает. */
const PROJECT = 'packages/example/src';

const LAYOUT: UiNamesLayout = {
  ui: `${PROJECT}/platform/ui`,
  logic: `${PROJECT}/frontend/{m}/logic`,
  channels: [
    `${PROJECT}/frontend/{m}/chat`,
    `${PROJECT}/frontend/{m}/telegram`,
    `${PROJECT}/frontend/{m}/web`,
    `${PROJECT}/frontend/{m}/web-app`,
  ],
  kits: [
    `${PROJECT}/frontend/telegram-kit`,
    `${PROJECT}/frontend/web-kit`,
    `${PROJECT}/frontend/web-app-kit`,
  ],
  shells: [`${PROJECT}/runners`],
  others: [
    'acceptance',
    'browser',
    'checks',
    'packages/agent/src',
    'packages/agent/testing',
    'packages/core/src',
    'packages/core/testing',
    'packages/chat-ui/src',
    'packages/chat-ui/testing',
    'packages/gen/src',
    'packages/tg-bot/src',
    'packages/tg-bot/dev',
    'packages/tg-bot/live',
    'packages/tg-bot/testing',
    'packages/web-ui/src',
    'packages/web-ui/testing',
    'packages/web-svelte/src',
  ],
  tests: ['packages', 'acceptance', 'checks', 'browser'],
};

/**
 * Учебные модули web-приложения без домена живут в раннере: каталог
 * `frontend/<m>` требует модуля в наборе графа (ARC-13), а их в нём нет.
 * Правило то же — своей раскладкой, где код модуля здесь.
 */
const TEACHING = `${PROJECT}/runners/web-app/modules`;
const TEACHING_LAYOUT: UiNamesLayout = {
  ui: LAYOUT.ui,
  logic: `${TEACHING}/{m}`,
  channels: [],
};

const format = (found: readonly Violation[]) =>
  found.map((v) => `${v.file}:${v.line} ${v.text}`);

describe('имена файлов UI в репо (NM-01)', () => {
  it('учебный проект, код пакетов и тесты репо названы и разложены по naming.md', () => {
    const dirs = new Set([
      PROJECT,
      ...(LAYOUT.others ?? []),
      ...(LAYOUT.tests ?? []),
    ]);
    const files = new Map<string, { path: string; text: string }>();
    for (const dir of dirs) {
      for (const f of SourceTree.read(ROOT, dir)) files.set(f.path, f);
    }

    const all = [...files.values()];
    const teaching = (path: string) => path.startsWith(`${TEACHING}/`);
    const found = [
      ...new UiFileNames(LAYOUT).check(all.filter((f) => !teaching(f.path))),
      ...new UiFileNames(TEACHING_LAYOUT).check(
        all.filter(
          (f) => teaching(f.path) || f.path.startsWith(`${LAYOUT.ui}/`),
        ),
      ),
    ];

    expect(format(found)).toEqual([]);
  });
});
