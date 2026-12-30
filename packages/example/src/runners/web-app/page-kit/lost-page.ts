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
  /** Страницу уже открывали: сама она больше не пробует. */
  private opened = false;
  private cancel: (() => void) | undefined;

  constructor(private readonly spec: LostPageSpec) {}

  /** Первая проба — через паузу: страница только что не ответила. */
  start(): void {
    const ms = LOST_PAUSES[Math.min(this.tries, LOST_PAUSES.length - 1)];
    this.tries += 1;
    this.cancel = this.spec.later(() => void this.now(), ms ?? 0);
  }

  /**
   * Сейчас: вернулась сеть или вернулись к вкладке; `pressed` — «Повторить».
   * Открытие могло не сменить страницу (ссылка на файл, «Стоп»): после него
   * пробует только нажатие — по таймеру файл скачивался бы по кругу.
   */
  async now(pressed = false): Promise<void> {
    if (this.busy || (this.opened && !pressed)) return;
    this.busy = true;
    this.cancel?.();
    try {
      if (await this.spec.ask()) {
        await this.spec.open();
        this.opened = true;
      }
    } catch {
      // Отказ пробы или открытия — пробуем после паузы.
    }
    this.busy = false;
    if (!this.opened) this.start();
  }
}
