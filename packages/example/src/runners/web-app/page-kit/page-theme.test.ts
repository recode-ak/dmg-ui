import { describe, expect, it } from 'bun:test';
import { themeWindow } from '../client/theme.fixture';
import { PageTheme } from './page-theme';

/** Что слышал подписчик источника темы и выбора. */
const heard = (theme: PageTheme) => {
  const themes: string[] = [];
  const choices: string[] = [];
  theme.source.subscribe((next) => themes.push(next));
  theme.choice.subscribe((next) => choices.push(next));
  return { themes, choices };
};

describe('PageTheme — тема страницы', () => {
  it('«как в системе» — модули получают тему системы и её смену', () => {
    const page = themeWindow();
    const theme = new PageTheme(page.browser);
    const { themes, choices } = heard(theme);

    page.system(true);

    expect(themes).toEqual(['light', 'dark']);
    expect(choices).toEqual(['system']);
    expect(theme.source.get()).toBe('dark');
  });

  it('выбранное показано и записано, система его не меняет', () => {
    const page = themeWindow();
    const theme = new PageTheme(page.browser);
    const { themes, choices } = heard(theme);

    theme.choose('dark');
    page.system(true);
    page.system(false);

    expect(themes).toEqual(['light', 'dark']);
    expect(choices).toEqual(['system', 'dark']);
    expect(page.store.get('dmg-theme')).toBe('dark');
    expect(page.style.colorScheme).toBe('dark');
  });

  it('снова «как в системе» — записи нет', () => {
    const page = themeWindow({ kept: 'dark' });
    const theme = new PageTheme(page.browser);

    theme.choose('system');

    expect(page.store.has('dmg-theme')).toBe(false);
    expect(theme.source.get()).toBe('light');
  });

  it('записать нельзя — выбор держится до перезагрузки', () => {
    const page = themeWindow({ closed: true });
    const theme = new PageTheme(page.browser);

    theme.choose('dark');

    expect(theme.choice.get()).toBe('dark');
    expect(page.style.colorScheme).toBe('dark');
  });

  it('выбор в другой вкладке — без перезагрузки, чужой ключ не в счёт', () => {
    const page = themeWindow();
    const theme = new PageTheme(page.browser);
    const { themes } = heard(theme);

    page.written('иное', 'dark');
    expect(theme.choice.get()).toBe('system');
    page.written('dmg-theme', 'dark');
    expect(page.style.colorScheme).toBe('dark');
    // Хранилище очищено целиком.
    page.written(null);

    expect(themes).toEqual(['light', 'dark', 'light']);
    expect(page.style.colorScheme).toBe('');
  });

  it('записанное показано сразу, и без скрипта в `<head>`', () => {
    const page = themeWindow({ kept: 'dark' });

    new PageTheme(page.browser);

    expect(page.style.colorScheme).toBe('dark');
    expect(page.media()).toEqual(['not all', 'all']);
  });

  it('отписанный молчит', () => {
    const theme = new PageTheme(themeWindow().browser);
    const seen: string[] = [];
    theme.source.subscribe((next) => seen.push(next))();

    theme.choose('dark');

    expect(seen).toEqual(['light']);
  });
});
