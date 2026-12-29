import { describe, expect, it } from 'bun:test';
import { retryModule, retryStays } from './module-retry';

describe('retryModule — «Повторить» отказавшего места', () => {
  const press = (reason: 'unavailable' | 'outdated' | 'crashed' | 'slow') => {
    const calls: string[] = [];
    retryModule(reason, { retry: () => calls.push('retry') }, () =>
      calls.push('reload'),
    );
    return calls;
  };

  it('упавший модуль показывается заново', () => {
    expect(press('crashed')).toEqual(['retry']);
  });

  it('едущий долго ждём дальше, без перезагрузки', () => {
    expect(press('slow')).toEqual(['retry']);
  });

  it('не приехавший и устаревший — перезагрузка страницы', () => {
    expect(press('unavailable')).toEqual(['reload']);
    expect(press('outdated')).toEqual(['reload']);
  });

  it('retryStays называет отказы без перезагрузки', () => {
    expect(
      (['crashed', 'slow', 'unavailable', 'outdated'] as const).filter(
        retryStays,
      ),
    ).toEqual(['crashed', 'slow']);
  });
});
