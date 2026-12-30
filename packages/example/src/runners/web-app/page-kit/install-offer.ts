/** Как поставить: `button` — браузер спросит сам, `steps` — только словами. */
export type InstallWay = 'button' | 'steps';

/** Событие Chrome и Samsung: в типах DOM его нет. */
type PromptEvent = Event & { prompt(): Promise<unknown> };

/** Safari на iPhone и iPad; у Chrome и Firefox там `Version/` нет. */
const SAFARI = /Version\/\S+.* Safari\//;

/**
 * Предложение поставить страницу на главный экран. Само не всплывает: каркас
 * показывает пункт меню, пока `way` не пуст. Создавать до первого `await`
 * клиента: событие приходит один раз и рано.
 * @see ./install-offer.test.ts
 */
export class InstallOffer {
  private prompt: PromptEvent | undefined;
  private told: (() => void) | undefined;
  private current: InstallWay | undefined;

  constructor(browser: Window) {
    const { navigator } = browser;
    // `false` — вкладка на iPhone, `true` — уже со значка, нет — не iPhone.
    const standalone =
      'standalone' in navigator ? navigator.standalone : undefined;
    // Тот же `standalone` и UA — у Safari на Mac, а у браузера внутри Telegram
    // тот же UA: отличают точность указателя и объект, который Telegram кладёт
    // в окно каждой страницы.
    if (
      standalone === false &&
      SAFARI.test(navigator.userAgent) &&
      !('TelegramWebviewProxy' in browser) &&
      browser.matchMedia('(pointer: coarse)').matches
    ) {
      this.current = 'steps';
    }
    browser.addEventListener('beforeinstallprompt', (event) => {
      // На компьютере пункта нет: значок установки рисует сам браузер.
      if (!browser.matchMedia('(pointer: coarse)').matches) return;
      event.preventDefault();
      this.prompt = event as PromptEvent;
      this.turn('button');
    });
    browser.addEventListener('appinstalled', () => this.turn(undefined));
  }

  get way(): InstallWay | undefined {
    return this.current;
  }

  /** Сказать о перемене `way`; один слушатель — каркас. */
  watch(told: () => void): void {
    this.told = told;
  }

  /** Окно браузера; второй раз то же событие не годится — пункт уходит. */
  async ask(): Promise<void> {
    const { prompt } = this;
    this.prompt = undefined;
    this.turn(undefined);
    try {
      await prompt?.prompt();
    } catch {
      // Окно не открылось — странице от этого ничего не делается.
    }
  }

  private turn(way: InstallWay | undefined): void {
    this.current = way;
    this.told?.();
  }
}
