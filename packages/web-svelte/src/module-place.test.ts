import { describe, expect, it } from 'bun:test';
import { childHolder, retryModule } from './module-place';

describe('retryModule — «Повторить» отказавшего места', () => {
  const press = (reason: 'unavailable' | 'outdated' | 'crashed') => {
    const calls: string[] = [];
    retryModule(reason, { retry: () => calls.push('retry') }, () =>
      calls.push('reload'),
    );
    return calls;
  };

  it('упавший модуль показывается заново', () => {
    expect(press('crashed')).toEqual(['retry']);
  });

  it('не приехавший и устаревший — перезагрузка страницы', () => {
    expect(press('unavailable')).toEqual(['reload']);
    expect(press('outdated')).toEqual(['reload']);
  });
});

describe('childHolder — узел модуля внутри места', () => {
  it('open добавляет новый узел в место, close снимает только его', () => {
    const children: { remove(): void }[] = [];
    const holder = childHolder(
      { append: (node) => void children.push(node) },
      () => {
        const node = {
          remove: () => void children.splice(children.indexOf(node), 1),
        };
        return node;
      },
    );

    const first = holder.open();
    const second = holder.open();
    holder.close(first);

    expect(first).not.toBe(second);
    expect(children).toEqual([second]);
  });
});
