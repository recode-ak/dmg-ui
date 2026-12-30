/** Паузы между пробами, мс: дальше — по последней. */
export const LOST_PAUSES = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

type LostPageSpec = {
  /** Отвечает ли сервер; бросок — нет. */
  readonly ask: () => Promise<boolean>;
  /** Открыть страницу заново. */
  readonly open: () => Promise<void>;
  /** Позвать через `ms`; ответ — отмена. */
  readonly later: (run: () => void, ms: number) => () => void;
};

/**
 * «Нет связи»: спрашивает сервер сама и открывает страницу, когда он ответил.
 * @see ./lost-page.test.ts
 */
export class LostPage {
  private tries = 0;
  private busy = false;
  private cancel: (() => void) | undefined;

  constructor(private readonly spec: LostPageSpec) {}

  /** Первая проба — через паузу: страница только что не ответила. */
  start(): void {
    const ms = LOST_PAUSES[Math.min(this.tries, LOST_PAUSES.length - 1)];
    this.tries += 1;
    this.cancel = this.spec.later(() => void this.now(), ms ?? 0);
  }

  /** Сейчас: «Повторить», вернулась сеть, вернулись к вкладке. */
  async now(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.cancel?.();
    try {
      if (await this.spec.ask()) {
        // Страница открывается заново: больше эта не спрашивает.
        await this.spec.open();
        return;
      }
    } catch {
      // Отказ пробы или открытия — пробуем после паузы.
    }
    this.busy = false;
    this.start();
  }
}
