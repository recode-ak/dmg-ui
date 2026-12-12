import { describe, expect, it } from 'bun:test';
import { ModuleSpecifiers } from './module-specifiers';
import { SourceFile } from './source-tree';

const list = (text: string) =>
  new ModuleSpecifiers(SourceFile.of('a.ts', text)).list();

describe('ModuleSpecifiers — разбор спецификаторов', () => {
  const forms: Array<[string, string]> = [
    ['import с привязками', "import { a } from 'x';"],
    ['import по умолчанию', "import a from 'x';"],
    ['import без привязок', "import 'x';"],
    ['import type', "import type { A } from 'x';"],
    ['require', "const a = require('x');"],
    ['export from', "export { a } from 'x';"],
    ['export * from', "export * from 'x';"],
    ['динамический import', "const m = await import('x');"],
    ['двойные кавычки', 'import "x";'],
    ['шаблон без интерполяции в import()', 'const m = await import(`x`);'],
  ];

  for (const [name, text] of forms) {
    it(`${name} даёт спецификатор`, () => {
      expect(list(text)).toEqual([{ specifier: 'x', line: 1 }]);
    });
  }

  it('шаблон с интерполяцией не разбирается', () => {
    const text = ['const m = await import(`x/', '$', '{name}`);'].join('');
    expect(list(text)).toEqual([]);
  });

  it('многострочный import — строка спецификатора', () => {
    expect(list("import {\n  a,\n  b,\n} from 'x';")).toEqual([
      { specifier: 'x', line: 4 },
    ]);
  });

  it('несколько спецификаторов — по строкам', () => {
    const found = list("import 'a';\n\nexport * from 'b';");
    expect(found).toEqual([
      { specifier: 'a', line: 1 },
      { specifier: 'b', line: 3 },
    ]);
  });
});

describe('ModuleSpecifiers — комментарии и строки (DEBT-UI-61)', () => {
  it('код-спан в JSDoc спецификатора не даёт', () => {
    const text = ['/** `from` ведёт на `start` */', "import 'x';"].join('\n');
    expect(list(text)).toEqual([{ specifier: 'x', line: 2 }]);
  });

  it('строчный и блочный комментарий с импортом спецификатора не дают', () => {
    const text = [
      "// import 'a';",
      "/* export * from 'b'; */",
      "import 'x';",
    ].join('\n');
    expect(list(text)).toEqual([{ specifier: 'x', line: 3 }]);
  });

  it('импорт в тексте строки спецификатора не даёт', () => {
    const text = ['const s = \'import x from "node:fs"\';', "import 'x';"].join(
      '\n',
    );
    expect(list(text)).toEqual([{ specifier: 'x', line: 2 }]);
  });

  it('импорт в шаблоне спецификатора не даёт, строки после шаблона — прежние', () => {
    const text = ['const s = `', "import 'a';", '`;', "import 'x';"].join('\n');
    expect(list(text)).toEqual([{ specifier: 'x', line: 4 }]);
  });

  it('// внутри строки — не комментарий', () => {
    const text = "const u = 'a//b'; import 'x';";
    expect(list(text)).toEqual([{ specifier: 'x', line: 1 }]);
  });

  it('место спецификатора через переносы и глубокий отступ — находится (строка — ключевого слова)', () => {
    const pad = ' '.repeat(16);
    const text = [
      'await import(',
      `${pad}'x'`,
      ');',
      'import {} from',
      "  'y';",
    ].join('\n');
    expect(list(text)).toEqual([
      { specifier: 'x', line: 1 },
      { specifier: 'y', line: 4 },
    ]);
  });

  it('экранированная кавычка в строке перед импортом не сбивает маску', () => {
    const text = "const s = 'it\\'s'; import 'x';";
    expect(list(text)).toEqual([{ specifier: 'x', line: 1 }]);
  });

  it('многострочный блочный комментарий — строки после него прежние', () => {
    const text = ['/*', " * import 'a';", ' */', "import 'x';"].join('\n');
    expect(list(text)).toEqual([{ specifier: 'x', line: 4 }]);
  });
});
