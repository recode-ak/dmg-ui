import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { ModuleSpecifiers } from './module-specifiers';
import { SourceTree } from './source-tree';

// Сверка разбора без парсера с парсером Bun (DEBT-UI-61): маска комментариев
// и строк не должна терять настоящий импорт — иначе проверка направлений
// пропустит нарушение молча. `scanImports` не видит импортов только типов и
// неиспользуемых, поэтому сверка — в одну сторону: всё, что нашёл Bun, есть и
// в разборе.

const ROOT = join(import.meta.dir, '..');
const DIRS = ['packages', 'checks', 'acceptance', 'browser', 'scripts'];

describe('ModuleSpecifiers — сверка с парсером Bun по репо', () => {
  it('каждый импорт, найденный Bun, есть в разборе', () => {
    const transpiler = new Bun.Transpiler({ loader: 'ts' });
    const lost = DIRS.flatMap((dir) =>
      SourceTree.read(ROOT, dir).flatMap((file) => {
        const found = new Set(
          new ModuleSpecifiers(file).list().map((s) => s.specifier),
        );
        return transpiler
          .scanImports(file.text)
          .filter(({ path }) => !found.has(path))
          .map(({ path }) => `${file.path}: ${path}`);
      }),
    );

    expect(lost).toEqual([]);
  });
});
