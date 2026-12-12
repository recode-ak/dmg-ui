import type { ModuleSpecifier } from './module-specifiers.types';
import type { SourceFile } from './source-tree';

/**
 * Поиск спецификаторов модулей в файле: `from '…'`, `import '…'`,
 * `import('…')`, `require('…')`, в том числе шаблон без интерполяции.
 * Комментарии и строки вне места спецификатора до поиска заменяются
 * пробелами (длина и строки текста прежние). Без парсера: остаток — DEBT-UI-61.
 * @see checks/module-specifiers.test.ts
 */
export class ModuleSpecifiers {
  protected static readonly PATTERN =
    /\b(?:from|import|require)\s*\(?\s*(['"`])([^'"`\n$]+)\1/g;
  /** Строка (у шаблона — многострочная) или комментарий — что раньше начнётся. */
  private static readonly LEXEME =
    /'(?:\\.|[^\\'\n])*'|"(?:\\.|[^\\"\n])*"|`(?:\\[\s\S]|[^\\`])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  /** Конец кода перед строкой-спецификатором (пробелы после него уже сняты). */
  private static readonly SPECIFIER_PLACE = /\b(?:from|import|require)\s*\(?$/;
  /** Сколько кода перед строкой-спецификатором достаточно для `SPECIFIER_PLACE`. */
  private static readonly KEYWORD_SPAN = 16;

  constructor(protected readonly file: SourceFile) {}

  list(): ModuleSpecifier[] {
    const code = ModuleSpecifiers.masked(this.file.text);
    return [...code.matchAll(ModuleSpecifiers.PATTERN)].map((m) => ({
      specifier: m[2] ?? '',
      line: this.file.lineAt(m.index),
    }));
  }

  /** Текст, где комментарии и строки вне места спецификатора — пробелы (переводы строк остаются). */
  private static masked(text: string): string {
    return text.replace(ModuleSpecifiers.LEXEME, (lexeme, offset: number) => {
      const isString = !lexeme.startsWith('/');
      if (isString && ModuleSpecifiers.atSpecifier(text, offset)) {
        return lexeme;
      }
      return lexeme.replace(/[^\n]/g, ' ');
    });
  }

  /** Перед строкой — `from`, `import`, `require` или их `(`: пробелы и переносы любой длины пропускаются. */
  private static atSpecifier(text: string, offset: number): boolean {
    let end = offset;
    while (end > 0 && /\s/.test(text.charAt(end - 1))) end--;
    const start = Math.max(0, end - ModuleSpecifiers.KEYWORD_SPAN);
    return ModuleSpecifiers.SPECIFIER_PLACE.test(text.slice(start, end));
  }
}
