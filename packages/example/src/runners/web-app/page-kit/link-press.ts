import type { PageClock, ViewSource } from 'dmg-ui/web-ui';

/** Что каркас говорит о связи после нажатия без неё. */
export type LinkState = 'quiet' | 'trying' | 'failed' | 'unsent';

/** Сколько «пробуем» видно самое малое: отказ за миллисекунды мелькнул бы. */
export const TRYING_MS = 1_000;

/**
 * Нажатие без связи: сразу пробовать соединиться и говорить об этом; само
 * нажатое не копится и не досылается — после возврата о действии напоминают.
 * @see ./link-press.test.ts
 */
export class LinkPress {
  private current: LinkState = 'quiet';
  private readonly listeners = new Set<(state: LinkState) => void>();
  private pressedAt = 0;
  /**
   * Нажимали действие: переход открывается сам, а оно не отправлено. Держится,
   * пока напоминание не прочитано: связь может мигнуть ещё раз.
   */
  private acted = false;
  /** Отмена отложенного `failed`. */
  private late: (() => void) | undefined;

  readonly state: ViewSource<LinkState> = {
    get: () => this.current,
    subscribe: (listener) => {
      this.listeners.add(listener);
      listener(this.current);
      return () => {
        this.listeners.delete(listener);
      };
    },
  };

  constructor(
    private readonly spec: { now(): boolean; readonly clock: PageClock },
  ) {}

  /** `act` — нажато действие, а не переход. */
  press(act: boolean): void {
    if (!this.spec.now()) {
      // Связь есть: напоминание прочитано.
      this.acted = false;
      if (this.current === 'unsent') this.turn('quiet');
      return;
    }
    this.cancelLate();
    this.pressedAt = this.spec.clock.now();
    this.acted ||= act;
    this.turn('trying');
  }

  /**
   * Уже нажатое оказалось действием: о нём напомнят после возврата. Второй раз
   * соединиться не просит.
   */
  act(): void {
    this.acted = true;
  }

  /** Попытка соединиться не удалась. */
  failed(): void {
    if (this.current !== 'trying' || this.late !== undefined) return;
    const { clock } = this.spec;
    const left = Math.min(
      TRYING_MS,
      Math.max(0, this.pressedAt + TRYING_MS - clock.now()),
    );
    if (left === 0) {
      this.turn('failed');
      return;
    }
    this.late = clock.after(left, () => {
      this.late = undefined;
      this.turn('failed');
    });
  }

  /**
   * Первое соединение: экрана до него не было, напоминать не о чем, а
   * «пробуем» не должно дожить до следующего обрыва.
   */
  connected(): void {
    this.cancelLate();
    this.acted = false;
    this.turn('quiet');
  }

  /** Связь вернулась. */
  linked(): void {
    this.cancelLate();
    this.turn(this.acted ? 'unsent' : 'quiet');
  }

  private cancelLate(): void {
    this.late?.();
    this.late = undefined;
  }

  private turn(next: LinkState): void {
    if (next === this.current) return;
    this.current = next;
    for (const listener of this.listeners) listener(next);
  }
}
