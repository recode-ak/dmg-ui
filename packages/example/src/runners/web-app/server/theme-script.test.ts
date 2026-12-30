import { describe, expect, it } from 'bun:test';
import { themeScript } from './theme-script';

const built = themeScript();

describe('themeScript — тема до первой отрисовки', () => {
  it('хеш — от того же текста, что встанет в HTML', async () => {
    const { text, hash } = await built;

    expect(hash).toBe(
      `'sha256-${new Bun.CryptoHasher('sha256').update(text).digest('base64')}'`,
    );
  });

  it('встаёт в тег как есть: без `<`, переводов строк HTML не выровняет', async () => {
    const { text } = await built;

    expect(text).toContain('dmg-theme');
    expect(text).not.toContain('<');
    expect(text).not.toContain('\r');
  });
});
