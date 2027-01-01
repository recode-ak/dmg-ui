/**
 * Куда вывести из встроенного браузера: ссылкой в Safari или в браузер
 * системы; `menu` — адреса нет, только словами про меню этого окна.
 */
export type ExitWay = 'safari' | 'browser' | 'menu';

/**
 * Встроенный браузер Telegram. По User-Agent его не узнать — он тот же, что у
 * системного; выдаёт объект, который Telegram кладёт в окно каждой страницы.
 */
export const insideTelegram = (browser: Window): boolean =>
  'TelegramWebviewProxy' in browser;

const way = (browser: Window): ExitWay => {
  if (browser.location.protocol !== 'https:') return 'menu';
  const { userAgent, maxTouchPoints } = browser.navigator;
  // iPad по умолчанию называет себя Mac: отличают касания.
  if (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (userAgent.includes('Macintosh') && maxTouchPoints > 1)
  ) {
    return 'safari';
  }
  return userAgent.includes('Android') ? 'browser' : 'menu';
};

/**
 * Выход из встроенного браузера Telegram в обычный: вход через Telegram внутри
 * него не доходит до возврата. Слов здесь нет — их даёт приложение.
 * @see ./telegram-exit.test.ts
 */
export class TelegramExit {
  /** Пусто — это не встроенный браузер, выводить некуда. */
  readonly way: ExitWay | undefined;

  constructor(private readonly browser: Window) {
    this.way = insideTelegram(browser) ? way(browser) : undefined;
  }

  /**
   * Адрес, открывающий нынешнюю страницу снаружи. Читать при нажатии: переходы
   * внутри страницы его меняют.
   */
  address(): string | undefined {
    const { host, pathname, search } = this.browser.location;
    const page = `${host}${pathname}${search}`;
    // Схему не http Telegram на iPhone отдаёт системе.
    if (this.way === 'safari') return `x-safari-https://${page}`;
    // Без `browser_fallback_url`: запасной адрес Telegram грузит у себя же.
    if (this.way === 'browser') {
      return `intent://${page}#Intent;scheme=https;end`;
    }
    return undefined;
  }
}
