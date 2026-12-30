import { describe, expect, it } from 'bun:test';
import { leaveTab } from './tab-leave';

const tab = () => {
  const log: unknown[] = [];
  const drafts = new Map([
    ['dmg:draft:anna|form', 'Хлеб'],
    ['dmg:kept:anna|todo', '[]'],
  ]);
  return {
    log,
    drafts,
    spec: {
      disconnect: () => log.push('disconnect'),
      unmount: () => log.push('unmount'),
      forget: () => log.push('forget'),
      drafts: {
        keys: () => [...drafts.keys()],
        remove: (key: string) => {
          log.push('remove');
          drafts.delete(key);
        },
      },
      reload: () => log.push('reload'),
    },
  };
};

describe('leaveTab — уход вкладки', () => {
  it('вышел сам: черновики стёрты после снятия каркаса и до перезагрузки', () => {
    const t = tab();

    leaveTab(t.spec, true);

    expect(t.log).toEqual([
      'disconnect',
      'unmount',
      'forget',
      'remove',
      'remove',
      'reload',
    ]);
    expect(t.drafts.size).toBe(0);
  });

  it('пришёл другой без отметки — черновики целы', () => {
    const t = tab();

    leaveTab(t.spec, false);

    expect(t.log).toEqual(['disconnect', 'unmount', 'forget', 'reload']);
    expect(t.drafts.size).toBe(2);
  });
});
