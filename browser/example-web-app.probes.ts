import type { BrowserPage } from './browser-page';

// Разделы ищутся по `data-region`, `data-module-status` и `data-screen`, а не
// по словам: слова и вид разметки сменятся.

export const region = (name: 'main' | 'side') => `[data-region="${name}"]`;

export const shown = (name: 'main' | 'side', screen: string) =>
  `${region(name)} [data-module-status="shown"] section[data-screen$="/${screen}"]`;

export const failure = (name: 'main' | 'side', reason: string) =>
  `${region(name)} [data-module-status="failed"] [data-module-failure="${reason}"]`;

export const RETRY = `${region('main')} [data-module-failure] ~ button`;

/** Пути загруженных страницей скриптов. */
export const scripts = (page: BrowserPage) =>
  page.evaluate<string[]>(
    `performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname).filter((path) => path.endsWith('.js'))`,
  );

/** Щелчок по ссылке меню. */
export const follow = (page: BrowserPage, path: string) =>
  page.click(`nav a[href="${path}"]`);
