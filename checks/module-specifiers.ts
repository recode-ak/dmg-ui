import type { ModuleSpecifier } from './module-specifiers.types';
import type { SourceFile } from './source-tree';

/**
 * Поиск спецификаторов модулей в файле: `from '…'`, `import '…'`,
 * `import('…')`, `require('…')`, в том числе шаблон без интерполяции.
 * Комментарии и строки вне места спецификатора до поиска заменяются
 * пробелами (длина и строки текста прежние) — код-спан JSDoc и импорт в
 * тексте строки спецификатора не дают. Без парсера: литерал регулярного
 * выражения с кавычкой и `import(переменная)` не разбираются (DEBT-UI-61).
 */
export class ModuleSpecifiers {
  protected static readonly PATTERN =
    /\b(?:from|import|require)\s*\(?\s*(['"`])([^'"`\n$]+)\1/g;
  /** Строка (у шаблона — многострочная) или комментарий — что раньше начнётся. */
  private static readonly LEXEME =
    /'(?:\\.|[^\\'\n])*'|"(?:\\.|[^\\"\n])*"|`(?:\\[\s\S]|[^\\`])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  /** Конец кода перед строкой-спецификатором. */
  private static readonly SPECIFIER_PLACE =
    /\b(?:from|import|require)\s*\(?\s*$/;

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
      const before = text.slice(Math.max(0, offset - 16), offset);
      if (isString && ModuleSpecifiers.SPECIFIER_PLACE.test(before)) {
        return lexeme;
      }
      return lexeme.replace(/[^\n]/g, ' ');
    });
  }
}
