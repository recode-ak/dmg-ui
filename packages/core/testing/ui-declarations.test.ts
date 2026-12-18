import { describe, expect, test } from 'bun:test';
import { UiDeclarations } from './ui-declarations';

// Разбор текста `.story` для места экрана (NM-01, R-55): имена относительных
// импортов и литерал `screens` Def сторис.

describe('UiDeclarations.importedNames', () => {
  test('именованные с псевдонимом, по умолчанию, пространство имён, type — имена по спецификатору', () => {
    const text = [
      "import { A, B as C, type D } from './a.screen';",
      "import E from '../e.screen';",
      "import * as F from './f.screen';",
      "import type { G } from './g.screen';",
      "import { H } from 'dmg-ui';",
    ].join('\n');

    expect(
      Object.fromEntries(new UiDeclarations(text).importedNames()),
    ).toEqual({
      './a.screen': ['A', 'C', 'D'],
      '../e.screen': ['E'],
      './f.screen': ['F'],
      './g.screen': ['G'],
    });
  });
});

describe('UiDeclarations.listedScreens', () => {
  const story = (screens: string, before = '') =>
    `${before}export const SStoryDef = StoryDef.define({\n  start: A,\n  screens: ${screens},\n});\n`;
  const listed = (text: string) => {
    const found = new UiDeclarations(text).listedScreens();
    return found === undefined ? undefined : [...found];
  };

  test('литерал — имена; комментарии не в счёт', () => {
    expect(listed(story('[A, // B\n  C]'))).toEqual(['A', 'C']);
  });

  test('вложенные скобки внутри литерала — список до парной скобки', () => {
    expect(listed(story('[list[0], B]'))).toEqual(['list', 'B']);
  });

  test('переменная, разворот, нет Def сторис — списка нет', () => {
    expect(listed(story('SCREENS'))).toBeUndefined();
    expect(listed(story('[A, ...MORE]'))).toBeUndefined();
    expect(listed('const screens = [A];\n')).toBeUndefined();
  });

  test('screens до Def сторис не берётся', () => {
    expect(
      listed(story('SCREENS', 'const x = { screens: [Z] };\n')),
    ).toBeUndefined();
  });
});
