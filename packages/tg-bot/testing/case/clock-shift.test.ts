import { describe, expect, test } from 'bun:test';
import { ClockShift } from './clock-shift';

// Сдвиг часов мира и кейса: форма `+<n><m|h|d>`, `n` — любое целое больше 0
// без ведущего нуля; миллисекунды — точно по единице.

describe('ClockShift', () => {
  const shifts: readonly [string, number][] = [
    ['+1m', 60_000],
    ['+90m', 5_400_000],
    ['+2h', 7_200_000],
    ['+12h', 43_200_000],
    ['+19d', 1_641_600_000],
  ];

  for (const [shift, ms] of shifts) {
    test(`${shift} — по форме, ${ms} мс`, () => {
      expect(ClockShift.fits(shift)).toBe(true);
      expect(ClockShift.ms(shift)).toBe(ms);
    });
  }

  for (const shift of ['+0d', '+09h', '-1d', '2d', '+2w', '+1.5h']) {
    test(`${shift} — мимо формы, миллисекунд нет`, () => {
      expect(ClockShift.fits(shift)).toBe(false);
      expect(ClockShift.ms(shift)).toBeUndefined();
    });
  }

  test('не строка — мимо формы', () => {
    expect(ClockShift.fits(90)).toBe(false);
  });
});
