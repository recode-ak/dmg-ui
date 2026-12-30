import { describe, expect, it } from 'bun:test';
import { themeWindow } from '../client/theme.fixture';
import { readTheme, showTheme } from './theme-choice';

const SYSTEM = [
  '(prefers-color-scheme: light)',
  '(prefers-color-scheme: dark)',
];

describe('readTheme — выбор устройства', () => {
  it.each(['light', 'dark'] as const)('записано %s — оно и есть', (kept) => {
    expect(readTheme(themeWindow({ kept }).browser)).toBe(kept);
  });

  it('нет записи, мусор и закрытое хранилище — как в системе', () => {
    for (const spec of [{}, { kept: 'синяя' }, { closed: true }]) {
      expect(readTheme(themeWindow(spec).browser)).toBe('system');
    }
  });
});

describe('showTheme — выбор на странице', () => {
  it('выбранная тема: color-scheme корня и одно мета на все условия', () => {
    const page = themeWindow();

    showTheme(page.browser.document, 'dark');

    expect(page.style.colorScheme).toBe('dark');
    expect(page.media()).toEqual(['not all', 'all']);
    showTheme(page.browser.document, 'light');
    expect(page.media()).toEqual(['all', 'not all']);
  });

  it('«как в системе» — стиль снят, условия мета прежние', () => {
    const page = themeWindow();
    showTheme(page.browser.document, 'dark');

    showTheme(page.browser.document, 'system');

    expect(page.style.colorScheme).toBe('');
    expect(page.media()).toEqual(SYSTEM);
  });
});
