import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

// Детали экрана `dmg-ui/web-ui/parts.css`: файл читается по имени входа.

const css = readFileSync(
  Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const found = (pattern: RegExp) =>
  [...new Set([...css.matchAll(pattern)].map(([, name = '']) => name))].sort();

const declared = found(/(--[\w-]+)\s*:/g);
const used = found(/var\(\s*(--[\w-]+)/g);
/** Селекторы и предпосылки `@media`: без тел объявлений, где точка — в числах. */
const selectors = css.match(/[^{};]+(?=\{)/g) ?? [];

describe('parts.css', () => {
  it('каждый var() объявлен, каждая переменная использована', () => {
    expect(used.filter((name) => !declared.includes(name))).toEqual([]);
    // Фон страницы сами детали не красят: его берёт расстановка продукта.
    expect(declared.filter((name) => !used.includes(name))).toEqual([
      '--dmg-paper',
    ]);
    expect(declared).toHaveLength(16);
    expect(declared.every((name) => name.startsWith('--dmg-'))).toBe(true);
  });

  it('select — поле: те же размеры, рамка, рамка ошибки и фокус', () => {
    const fields = selectors.filter((selector) =>
      /\btextarea\b/.test(selector),
    );
    const sized = fields.filter((selector) => !selector.includes('.dmg-pick'));
    const own = /\.dmg-field textarea\s*$/;

    expect(sized.length).toBeGreaterThan(2);
    // Высота многострочного и растяжка — только у `textarea`.
    expect(
      sized.filter(
        (selector) => !own.test(selector) && !/\bselect\b/.test(selector),
      ),
    ).toEqual([]);
  });

  it('классы начинаются с dmg-', () => {
    const classes = selectors.flatMap((selector) =>
      [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name]) => name),
    );

    expect(classes.length).toBeGreaterThan(10);
    expect(classes.filter((name) => !name?.startsWith('dmg-'))).toEqual([]);
  });

  it('ничего не тянет извне: политика содержимого страницы это не пустит', () => {
    expect(css).not.toContain('url(');
    expect(css).not.toContain('@import');
  });
});

describe('лист раскладки примера web-app', () => {
  const sheet = readFileSync(
    Bun.fileURLToPath(
      new URL(
        '../packages/example/src/runners/web-app/page-kit/page.css',
        import.meta.url,
      ),
    ),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');

  // Договор деталей — переменные и классы: имя keyframes пакета не обещано.
  it('берёт только свои @keyframes', () => {
    const own = [...sheet.matchAll(/@keyframes\s+([\w-]+)/g)].map(
      ([, name]) => name,
    );
    const taken = [...sheet.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)]
      .flatMap(([, value = '']) => value.split(/[\s,]+/))
      .filter((word) => /^[a-z]+-[\w-]+$/.test(word));

    expect(taken.length).toBeGreaterThan(0);
    expect(taken.filter((name) => !own.includes(name))).toEqual([]);
  });
});
