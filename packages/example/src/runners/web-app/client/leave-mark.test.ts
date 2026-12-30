import { describe, expect, it } from 'bun:test';
import { LeaveMark } from './leave-mark';
import type { WhoAmI } from './who-am-i';

const ANNA = 'anna-uuid';
const BORIS = 'boris-uuid';

/** Окно вкладки: хранилище в памяти и слушатели. */
const browser = () => {
  const stored = new Map<string, string>();
  const storage: ((event: { key: string | null }) => void)[] = [];
  const visibility: (() => void)[] = [];
  return {
    stored,
    made: {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => {
          stored.set(key, value);
        },
        removeItem: (key: string) => {
          stored.delete(key);
        },
      },
      addEventListener: (
        _type: 'storage',
        handler: (event: { key: string | null }) => void,
      ) => {
        storage.push(handler);
      },
      document: {
        addEventListener: (_type: 'visibilitychange', handler: () => void) => {
          visibility.push(handler);
        },
      },
    },
    changed: (key: string | null) => {
      for (const handler of storage) handler({ key });
    },
    visible: () => {
      for (const handler of visibility) handler();
    },
  };
};

const user = (uuid: string): WhoAmI => ({
  kind: 'answer',
  who: 'user',
  uuid,
  release: 'r',
});

describe('LeaveMark — отметка выхода в localStorage', () => {
  it('поставить и спросить: стоит ли отметка этого человека', () => {
    const mark = new LeaveMark(browser().made);
    expect(mark.has(ANNA)).toBe(false);

    mark.set(ANNA);

    expect(mark.has(ANNA)).toBe(true);
    expect(mark.has(BORIS)).toBe(false);
  });

  it('вышел один, потом другой — отметка первого на месте', () => {
    const tabs = browser().made;
    const mark = new LeaveMark(tabs);
    mark.set(ANNA);
    mark.seen(user(BORIS));

    mark.set(BORIS);

    expect(mark.has(ANNA)).toBe(true);
    expect(mark.has(BORIS)).toBe(true);
  });

  it.each([
    ['тот же человек вошёл снова — своя снята', user(ANNA), false],
    ['вошёл другой — стоит', user(BORIS), true],
    [
      'гость — стоит',
      { kind: 'answer', who: 'guest', uuid: ANNA, release: 'r' } as const,
      true,
    ],
    ['ответа нет — стоит', { kind: 'unreachable' } as const, true],
  ])('%s', (_name, me, left) => {
    const mark = new LeaveMark(browser().made);
    mark.set(ANNA);

    mark.seen(me);

    expect(mark.has(ANNA)).toBe(left);
  });

  it('бросающее хранилище: отметки нет и ошибки нет', () => {
    const { made } = browser();
    const mark = new LeaveMark({
      ...made,
      get localStorage(): never {
        throw new Error('SecurityError');
      },
    });

    mark.set(ANNA);
    mark.seen(user(ANNA));

    expect(mark.has(ANNA)).toBe(false);
  });

  it('повод спросить: своя отметка изменилась или на вкладку вернулись', () => {
    const tab = browser();
    let asked = 0;
    new LeaveMark(tab.made).watch(() => {
      asked += 1;
    });

    tab.changed('чужой ключ');
    tab.changed(null);
    expect(asked).toBe(0);
    new LeaveMark(tab.made).set(ANNA);
    const [key = ''] = tab.stored.keys();
    tab.changed(key);
    expect(asked).toBe(1);
    tab.visible();

    expect(asked).toBe(2);
  });
});
