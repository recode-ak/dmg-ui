import type { PageClock } from './page-clock.types';
import { PULSE } from './page-pulse.const';

export type PagePulseSpec = {
  readonly clock: PageClock;
  /** Отправить `ping`. */
  readonly ask: () => void;
  /** Соединение умерло молча. */
  readonly lost: () => void;
};

/**
 * Пульс соединения (D-UI-265): сервер молчит — спросить, не ответил — обрыв.
 * Ответ — любой кадр. Таймер один; опоздал он (вкладка спала) — вопрос
 * задаётся заново: ответ мог лежать в очереди.
 * @see ./page-pulse.test.ts
 */
export class PagePulse {
  private heardAt: number;
  /** Время вопроса, ждущего ответа; нет — не спрашивали. */
  private askedAt: number | undefined;
  private cancel: () => void = () => {};

  constructor(private readonly spec: PagePulseSpec) {
    this.heardAt = spec.clock.now();
    this.arm(PULSE.silentMs);
  }

  /** Пришёл кадр сервера — любой. */
  heard(): void {
    this.heardAt = this.spec.clock.now();
    this.askedAt = undefined;
  }

  /**
   * Есть повод: человек вернулся, сеть появилась, что-то нажато. Только здесь
   * долгая тишина — обрыв без вопроса: по таймеру это правило рвало бы живые
   * фоновые вкладки, где браузер растягивает таймеры.
   */
  check(): void {
    const now = this.spec.clock.now();
    if (now - this.heardAt >= PULSE.asleepMs) {
      this.spec.lost();
      return;
    }
    if (this.askedAt !== undefined) {
      // Свежий вопрос ждёт ответа; старый или из будущего — вкладка уснула.
      const waited = now - this.askedAt;
      if (waited >= 0 && waited < PULSE.answerMs) return;
    }
    this.ask();
  }

  /**
   * Уходит вызов. Не перед каждым: на медленной сети чтения идут цепочкой, и
   * ответ на вопрос встал бы за большим ответом — обрыв по кругу.
   */
  calling(): void {
    if (this.spec.clock.now() - this.heardAt >= PULSE.answerMs) this.check();
  }

  stop(): void {
    this.cancel();
  }

  private ask(): void {
    this.askedAt = this.spec.clock.now();
    this.arm(PULSE.answerMs);
    this.spec.ask();
  }

  private tick(): void {
    const now = this.spec.clock.now();
    if (this.askedAt === undefined) {
      const silent = now - this.heardAt;
      // Часы ушли назад — тишину не измерить: спросить.
      if (silent < 0 || silent >= PULSE.silentMs) this.ask();
      else this.arm(PULSE.silentMs - silent);
      return;
    }
    const waited = now - this.askedAt;
    if (waited < 0 || waited >= 2 * PULSE.answerMs) this.ask();
    else if (waited >= PULSE.answerMs) this.spec.lost();
    else this.arm(PULSE.answerMs - waited);
  }

  private arm(ms: number): void {
    this.cancel();
    this.cancel = this.spec.clock.after(ms, () => this.tick());
  }
}
