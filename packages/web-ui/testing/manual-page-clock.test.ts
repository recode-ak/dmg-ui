import { describe, expect, test } from 'bun:test';
import { ManualPageClock } from './manual-page-clock';

describe('ManualPageClock', () => {
  test('отмена после sleep отменяет: вызова нет', () => {
    const clock = new ManualPageClock();
    let calls = 0;
    const cancel = clock.after(100, () => {
      calls += 1;
    });

    clock.sleep(3_600_000);
    cancel();
    clock.advance(100);

    expect(calls).toBe(0);
    expect(clock.pending()).toEqual([]);
  });
});
