import type { AppGiven, ViewSource } from 'dmg-ui/web-ui';

/**
 * Тема системы: выбора руками пока нет. Стили берут её сами (`light-dark()`),
 * источник нужен модулям.
 * @see ./theme-source.test.ts
 */
export const themeSource = (
  browser: Pick<Window, 'matchMedia'>,
): ViewSource<AppGiven['theme']> => {
  const dark = browser.matchMedia('(prefers-color-scheme: dark)');
  const get = (): AppGiven['theme'] => (dark.matches ? 'dark' : 'light');
  return {
    get,
    subscribe: (listener) => {
      const tell = () => listener(get());
      dark.addEventListener('change', tell);
      tell();
      return () => dark.removeEventListener('change', tell);
    },
  };
};
