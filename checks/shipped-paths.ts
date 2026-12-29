import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { SourceFile } from './source-tree';
import type { Violation } from './violation.types';

/**
 * Пути кодом поставляемого листа на файлы репо: на то, что не едет в поставку, лист не ссылается,
 * а называет путь (D-185 ядра), — переименование без этой проверки прошло бы молча.
 * Проверяется код без пробелов с корнем `packages/`, `acceptance/`, `browser/`, `checks/`;
 * хвост `:строка` отбрасывается. Шаблоны (`<имя>`, `*`, `{a,b}`, `…`) и каталоги запуска
 * (сегмент с точки) не проверяются.
 */
export class ShippedPathChecker {
  protected static readonly PATH =
    /`((?:packages|acceptance|browser|checks)\/[^`\s]*)`/g;
  protected static readonly NOT_A_FILE = /[<>*{}…]|\/\./;
  protected static readonly LINES = /:\d+(?:-\d+)?$/;

  constructor(protected readonly root: string) {}

  check(leaf: SourceFile): Violation[] {
    return leaf.lines().flatMap((text, index) =>
      [...text.matchAll(ShippedPathChecker.PATH)].flatMap((match) => {
        const path = (match[1] ?? '').replace(ShippedPathChecker.LINES, '');
        if (ShippedPathChecker.NOT_A_FILE.test(path)) return [];
        if (existsSync(join(this.root, path))) return [];
        return [
          {
            file: leaf.path,
            line: index + 1,
            text: `${path}: нет такого файла или каталога`,
          },
        ];
      }),
    );
  }
}
