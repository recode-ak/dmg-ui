import { describe, expect, it } from 'bun:test';
import { PageBrowserDrafts } from 'dmg-ui/web-ui';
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

  it('выбор темы — устройства: выход его не стирает', () => {
    const store = (entries: Record<string, string>) => {
      const map = new Map(Object.entries(entries));
      return {
        map,
        get length() {
          return map.size;
        },
        key: (index: number) => [...map.keys()][index] ?? null,
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => void map.set(key, value),
        removeItem: (key: string) => void map.delete(key),
      };
    };
    const session = store({ 'dmg:draft:anna|form': 'Хлеб' });
    const local = store({ 'dmg-theme': 'dark' });
    const browser = { sessionStorage: session, localStorage: local };

    leaveTab({ ...tab().spec, drafts: new PageBrowserDrafts(browser) }, true);

    expect([...session.map.keys()]).toEqual([]);
    expect([...local.map]).toEqual([['dmg-theme', 'dark']]);
  });
});
