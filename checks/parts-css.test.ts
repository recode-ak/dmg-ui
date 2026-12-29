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
