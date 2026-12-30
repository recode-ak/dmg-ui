import { describe, expect, it } from 'bun:test';
import { themeSource } from './theme-source';

/** Подставной `matchMedia`: схема и слушатели смены. */
const system = (dark: boolean) => {
  const listeners = new Set<() => void>();
  const queries: string[] = [];
  const query = {
    matches: dark,
    addEventListener: (_: 'change', listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_: 'change', listener: () => void) => {
      listeners.delete(listener);
    },
  };
  return {
    browser: {
      matchMedia: (text: string) => {
        queries.push(text);
        return query;
      },
    } as unknown as Window,
    queries,
    listeners,
    turn: (next: boolean) => {
      query.matches = next;
      for (const listener of listeners) listener();
    },
  };
};

describe('themeSource — тема системы', () => {
  it('читает prefers-color-scheme', () => {
    const light = system(false);

    expect(themeSource(light.browser).get()).toBe('light');
    expect(themeSource(system(true).browser).get()).toBe('dark');
    expect(light.queries).toEqual(['(prefers-color-scheme: dark)']);
  });

  it('слушатель зовётся сразу и на смену, отписанный молчит', () => {
    const { browser, turn, listeners } = system(false);
    const seen: string[] = [];
    const stop = themeSource(browser).subscribe((theme) => seen.push(theme));

    turn(true);
    stop();
    stop();
    turn(false);

    expect(seen).toEqual(['light', 'dark']);
    expect(listeners.size).toBe(0);
  });
});
