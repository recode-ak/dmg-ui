import { describe, expect, test } from 'bun:test';
import { PageLogThrottle } from './page-log-throttle';

describe('PageLogThrottle', () => {
  test('причина — не чаще раза в час; у причин счёт свой', () => {
    const time = { now: 1_000 };
    const throttle = new PageLogThrottle({ now: () => time.now });

    expect(throttle.due('origin')).toBe(true);
    expect(throttle.due('token')).toBe(true);
    time.now += 3_599_999;
    expect(throttle.due('origin')).toBe(false);
    time.now += 1;
    expect(throttle.due('origin')).toBe(true);
    expect(throttle.due('origin')).toBe(false);
  });

  test('часы ушли назад — причина не замолкает надолго', () => {
    const time = { now: 10_000_000 };
    const throttle = new PageLogThrottle({ now: () => time.now });
    throttle.due('origin');

    time.now = 0;

    expect(throttle.due('origin')).toBe(true);
  });

  test('без часов — часы среды', () => {
    const throttle = new PageLogThrottle();

    expect([throttle.due('origin'), throttle.due('origin')]).toEqual([
      true,
      false,
    ]);
  });
});
