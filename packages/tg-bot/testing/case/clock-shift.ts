import type { ChatClockShift } from './chat-case.types';

/** Сдвиг вперёд: `+<n><m|h|d>`, `n` — целое больше 0 без ведущего нуля. */
const SHIFT = /^\+([1-9][0-9]*)([mhd])$/;

const UNIT_MS: Readonly<Record<string, number>> = {
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

/**
 * Сдвиг часов мира и кейса (D-UI-210): только вперёд, минуты, часы или
 * сутки — формы `/clock` dev-режима. Один разбор на шаг часов мира и схему
 * кейса.
 */
export class ClockShift {
  /** Форма сдвига словами — в отказах мира и схемы. */
  static readonly FORM = 'сдвиг часов — только вперёд: +<n><m|h|d>';

  private constructor() {}

  /** Значение — сдвиг по форме. */
  static fits(value: unknown): value is ChatClockShift {
    return typeof value === 'string' && SHIFT.test(value);
  }

  /** Сдвиг в миллисекундах; мимо формы — `undefined`. */
  static ms(value: string): number | undefined {
    const match = SHIFT.exec(value);
    if (match === null) return undefined;
    return Number(match[1]) * (UNIT_MS[match[2] as string] as number);
  }
}
