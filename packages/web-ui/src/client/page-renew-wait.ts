import type { PageClock } from './page-clock.types';

/**
 * Одно ожидание начатых действий при смене прав (D-UI-239): общий срок на
 * ожидание до смены контекста и на перечитывание областей; обрыв соединения
 * прекращает его раньше.
 */
export class PageRenewWait {
  /** Срок вышел: дальше действий не ждут. */
  expired = false;
  /** Соединение оборвалось: права придут в новом `hello`. */
  broken = false;
  private readonly ended = Promise.withResolvers<void>();

  /** Снять срок; повтор — без действия. */
  readonly cancel: () => void;

  constructor(clock: PageClock, ms: number) {
    this.cancel = clock.after(ms, () => {
      this.expired = true;
      this.ended.resolve();
    });
  }

  get over(): boolean {
    return this.expired || this.broken;
  }

  break(): void {
    this.broken = true;
    this.cancel();
    this.ended.resolve();
  }

  /** Дождаться всей работы `work` или конца ожидания; не отклоняется. */
  async all(work: readonly Promise<unknown>[]): Promise<void> {
    await Promise.race([Promise.allSettled(work), this.ended.promise]);
  }
}
