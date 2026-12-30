import { describe, expect, it } from 'bun:test';
import { contentHash, freshFile, lastingFile } from './page-files';

describe('готовый ответ сервера', () => {
  it.each([
    ['lastingFile', lastingFile, 'public, max-age=31536000, immutable'],
    ['freshFile', freshFile, 'no-store'],
  ])('%s — тело, тип, nosniff и свой срок', (_name, make, cache) => {
    expect(make('тело', 'text/css')).toEqual({
      body: 'тело',
      headers: {
        'Content-Type': 'text/css',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': cache,
      },
    });
  });

  it('хеш — восемь знаков, повторяем и меняется с содержимым', () => {
    const bytes = new TextEncoder().encode('а');

    expect(contentHash('а')).toMatch(/^[0-9a-f]{8}$/);
    expect(contentHash('а')).toBe(contentHash('а'));
    expect(contentHash(bytes)).toBe(contentHash('а'));
    expect(contentHash('б')).not.toBe(contentHash('а'));
  });
});
