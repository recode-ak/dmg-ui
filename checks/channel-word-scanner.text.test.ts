import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { ChannelWordScanner } from './channel-word-scanner';
import { SourceFile, SourceTree } from './source-tree';

// Исключения входа `dmg-ui/text`: проверка адреса ссылки называет класс ядра
// `ExternalUrl`, тест ссылок — адреса. Остальной каталог проверяется.

const ROOT = resolve(import.meta.dir, '..');
const DIR = 'packages/core/src/text';
const IMPORT = "import { ExternalUrl } from '../address/external-url';";

const lines = (path: string, text: string) =>
  new ChannelWordScanner()
    .scan([SourceFile.of(path, text)])
    .map((violation) => violation.line);

describe('ChannelWordScanner — исключения dmg-ui/text', () => {
  it('две дословные строки проверки адреса разрешены, соседние — нет', () => {
    expect(
      lines(
        `${DIR}/marked-link.ts`,
        `${IMPORT}\n    return ExternalUrl.isSafe(address);\n// url\n`,
      ),
    ).toEqual([3]);
  });

  it('те же строки в другом файле — нарушение', () => {
    expect(lines(`${DIR}/marked-parser.ts`, `${IMPORT}\n`)).toEqual([1]);
  });

  it('тест ссылок исключён целиком, соседний тест — нет', () => {
    expect(lines(`${DIR}/marked-text.link.test.ts`, '// https\n')).toEqual([]);
    expect(lines(`${DIR}/marked-text.test.ts`, '// https\n')).toEqual([1]);
  });

  it('каталог text слов канала не содержит', () => {
    const files = SourceTree.read(ROOT, DIR);
    expect(files.length).toBeGreaterThan(0);
    expect(new ChannelWordScanner().scan(files)).toEqual([]);
  });
});
