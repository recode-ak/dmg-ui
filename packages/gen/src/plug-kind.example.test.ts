import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  GenLayout,
  type GenPlan,
  type LayerPlace,
  ProjectConfig,
} from 'dmg-core/gen';
import { PlugKind } from './plug-kind';

// Образец: раскладка `single` учебного проекта (без пакетов). План вида
// для вклада `tasks-section` модуля `todo` в место `profile-section` профиля
// повторяет файлы примера: пути, экспорты-значения и импорт места; строка
// правки набора уже есть в его `index.ts`.

const ROOT = resolve(import.meta.dir, '../../..');
const SRC = 'packages/example/src';

const LAYERS: Record<string, LayerPlace> = {
  ui: { dir: `${SRC}/platform/ui` },
  'fe-app': { dir: `${SRC}/frontend/app` },
  'fe-logic': { dir: `${SRC}/frontend/{m}/logic` },
  'fe-chat': { dir: `${SRC}/frontend/{m}/chat` },
  'chat-kit': { dir: `${SRC}/frontend/chat-kit` },
  'fe-telegram': { dir: `${SRC}/frontend/{m}/telegram` },
  'telegram-kit': { dir: `${SRC}/frontend/telegram-kit` },
  'fe-web': { dir: `${SRC}/frontend/{m}/web` },
  'web-kit': { dir: `${SRC}/frontend/web-kit` },
};

const EXAMPLE_FILES = [
  `${SRC}/frontend/todo/logic/shared/tasks-section.pcode.ts`,
  `${SRC}/platform/ui/todo/shared/tasks-section.plug.ts`,
];

const plan = (): GenPlan =>
  new PlugKind().plan(
    [
      'todo',
      'shared',
      'tasks-section',
      'profile/check-profile/profile-section',
    ],
    {
      layout: GenLayout.from(ProjectConfig.parse({ layers: LAYERS }), ROOT),
    },
  );

/** Экспорты-значения файла: `export const|class|function` и `export { x }` без `export type` */
const valueExports = (text: string): string[] => {
  const names = [
    ...text.matchAll(/^export (?:const|class|function) (\w+)/gm),
  ].map((match) => match[1] ?? '');
  for (const match of text.matchAll(/^export \{([^}]*)\}/gm)) {
    names.push(
      ...(match[1] ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    );
  }
  return names.sort();
};

describe('PlugKind — образец: вклад tasks-section модуля todo', () => {
  it('пути плана — файлы примера, и каждый есть на диске', () => {
    const files = plan()
      .files.map((file) => relative(ROOT, file.path))
      .sort();

    expect(files).toEqual(EXAMPLE_FILES);
    for (const path of files) {
      expect(existsSync(join(ROOT, path))).toBe(true);
    }
  });

  it('экспорты-значения каждого файла совпадают с файлом примера', () => {
    for (const file of plan().files) {
      const example = readFileSync(file.path, 'utf8');

      expect(valueExports(file.content)).toEqual(valueExports(example));
    }
  });

  it('строки правки набора есть в index.ts описания примера дословно', () => {
    const exports = plan().edits.filter(
      (edit) => edit.marker === '// gen:exports',
    );
    const index = join(ROOT, `${SRC}/platform/ui/index.ts`);

    expect(exports).toHaveLength(1);
    for (const edit of exports) {
      expect(edit.path).toBe(index);
      expect(readFileSync(index, 'utf8')).toContain(edit.line);
    }
  });

  it('импорт места в описании вклада — строка файла примера дословно', () => {
    const def = plan().files.find((file) => file.path.endsWith('.plug.ts'));
    const line = def?.content
      .split('\n')
      .find((row) => row.includes('.socket'));

    expect(line).toBeDefined();
    expect(readFileSync(def?.path ?? '', 'utf8')).toContain(line ?? '');
  });
});
