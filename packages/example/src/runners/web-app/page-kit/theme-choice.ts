import type { AppGiven } from 'dmg-ui/web-ui';

/** Выбор человека на этом устройстве; `system` — как в системе. */
export type ThemeChoice = AppGiven['theme'] | 'system';

/** Ключ в `localStorage`: выход его не стирает, выбор — устройства. */
export const THEME_KEY = 'dmg-theme';

/**
 * Что записано; нет записи, мусор и закрытое хранилище — как в системе.
 * @see ./theme-choice.test.ts
 */
export const readTheme = (browser: Window): ThemeChoice => {
  try {
    const kept = browser.localStorage.getItem(THEME_KEY);
    return kept === 'light' || kept === 'dark' ? kept : 'system';
  } catch {
    return 'system';
  }
};

/**
 * Выбор на странице: `color-scheme` корня перекрашивает `light-dark()`, из
 * мета `theme-color` действует одно — выбранной темы.
 */
export const showTheme = (page: Document, choice: ThemeChoice): void => {
  page.documentElement.style.colorScheme = choice === 'system' ? '' : choice;
  for (const meta of page.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"][data-theme]',
  )) {
    const { theme } = meta.dataset;
    if (choice === 'system') meta.media = `(prefers-color-scheme: ${theme})`;
    else meta.media = theme === choice ? 'all' : 'not all';
  }
};
