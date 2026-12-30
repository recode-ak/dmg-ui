import type { AppGiven, ViewSource } from 'dmg-ui/web-ui';
import {
  readTheme,
  showTheme,
  THEME_KEY,
  type ThemeChoice,
} from './theme-choice';

type Theme = AppGiven['theme'];

/** Значение с подписчиками: слушатель зовётся сразу и на смену. */
const cell = <T>(read: () => T) => {
  const listeners = new Set<(value: T) => void>();
  let last = read();
  const source: ViewSource<T> = {
    get: read,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(read());
      return () => listeners.delete(listener);
    },
  };
  return {
    source,
    tell: () => {
      const next = read();
      if (next === last) return;
      last = next;
      for (const listener of listeners) listener(next);
    },
  };
};

/**
 * Тема страницы: выбор устройства и то, что из него и системы выходит. Стили
 * берут `color-scheme` сами (`light-dark()`), источники нужны модулям и
 * списку выбора.
 * @see ./page-theme.test.ts
 */
export class PageTheme {
  /** Какая тема сейчас — это получают модули. */
  readonly source: ViewSource<Theme>;
  /** Что выбрано. */
  readonly choice: ViewSource<ThemeChoice>;
  private chosen: ThemeChoice;
  private readonly tell: () => void;

  constructor(private readonly browser: Window) {
    this.chosen = readTheme(browser);
    // Скрипта в `<head>` может не быть: модули и страница не расходятся.
    showTheme(browser.document, this.chosen);
    const dark = browser.matchMedia('(prefers-color-scheme: dark)');
    const shown = cell<Theme>(() => {
      if (this.chosen !== 'system') return this.chosen;
      return dark.matches ? 'dark' : 'light';
    });
    const choice = cell(() => this.chosen);
    this.source = shown.source;
    this.choice = choice.source;
    this.tell = () => {
      choice.tell();
      shown.tell();
    };
    dark.addEventListener('change', this.tell);
    // Выбрали в другой вкладке; `null` — хранилище очищено целиком.
    browser.addEventListener('storage', ({ key }) => {
      if (key === THEME_KEY || key === null) this.apply(readTheme(browser));
    });
  }

  /** Показать и записать; записать нельзя — держится до перезагрузки. */
  choose(next: ThemeChoice): void {
    this.apply(next);
    try {
      if (next === 'system') this.browser.localStorage.removeItem(THEME_KEY);
      else this.browser.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Хранилище закрыто или полно: выбор уже на странице.
    }
  }

  private apply(next: ThemeChoice): void {
    this.chosen = next;
    showTheme(this.browser.document, next);
    this.tell();
  }
}
