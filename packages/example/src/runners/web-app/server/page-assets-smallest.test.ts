import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { pageAssets } from './page-assets';

// Наименьший клиент собирается сборкой, которую продукт берёт файлом.

const MODULES = [
  'todo',
  'users',
  'profile',
  'announcements',
  'faulty',
  'missing',
];

describe('smallest — наименьший клиент', () => {
  it('сборка: каждый модуль — своим куском, /_me не спрашивают', async () => {
    const { code, chunks } = await pageAssets({
      entry: resolve(import.meta.dir, '../smallest/main.ts'),
      sheets: [resolve(import.meta.dir, '../page-kit/page.css')],
    });
    const all = [code, ...chunks.values()].join('\n');

    expect(all).not.toContain('/_me');
    expect(all).toContain('/_socket');
    // Кусок раздела отдаёт наружу его `<раздел>Module` — по нему и виден.
    const chunkOf = (name: string) =>
      [...chunks]
        .filter(([, text]) =>
          new RegExp(`export\\{[^}]*\\bas ${name}\\b`).test(text),
        )
        .map(([path]) => path);
    const own = MODULES.map((name) => chunkOf(`${name}Module`));
    expect(own.map((found) => found.length)).toEqual(MODULES.map(() => 1));
    expect(new Set(own.flat()).size).toBe(MODULES.length);
  });
});
