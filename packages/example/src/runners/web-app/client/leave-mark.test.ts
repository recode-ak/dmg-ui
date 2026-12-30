import { describe, expect, it } from 'bun:test';
import { LeaveMark, LeaveNote } from './leave-mark';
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

describe('LeaveNote — записка «выхожу» этой вкладки', () => {
  /** Хранилище одной вкладки и то, что вышло из сверки записки. */
  const noted = () => {
    const stored = new Map<string, string>();
    const made = {
      sessionStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => {
          stored.set(key, value);
        },
        removeItem: (key: string) => {
          stored.delete(key);
        },
      },
    };
    const left: string[] = [];
    const settle = (me: WhoAmI) =>
      new LeaveNote(made).settle(me, (uuid) => left.push(uuid));
    new LeaveNote(made).set(ANNA);
    return { stored, made, left, settle };
  };

  const answered = (who: 'none' | 'guest'): WhoAmI => ({
    kind: 'answer',
    who,
    release: 'r',
  });

  it('тот же человек — выход не состоялся: записка снята, уходить некому', () => {
    const tab = noted();

    tab.settle(user(ANNA));

    expect(tab.left).toEqual([]);
    expect(tab.stored.size).toBe(0);
  });

  it.each([
    ['гость', answered('guest')],
    ['никого', answered('none')],
    ['другой', user(BORIS)],
  ])('%s — выход состоялся: ушёл вышедший, записка снята', (_name, me) => {
    const tab = noted();

    tab.settle(me);
    tab.settle(me);

    expect(tab.left).toEqual([ANNA]);
    expect(tab.stored.size).toBe(0);
  });

  it.each([
    ['ответа нет', { kind: 'unreachable' } as const],
    ['ответ не по форме', { kind: 'broken' } as const],
  ])('%s — записка ждёт следующего запуска', (_name, me) => {
    const tab = noted();

    tab.settle(me);
    expect(tab.left).toEqual([]);
    tab.settle(answered('guest'));

    expect(tab.left).toEqual([ANNA]);
  });

  it('снятая записка: сверять нечего', () => {
    const tab = noted();
    new LeaveNote(tab.made).clear();

    tab.settle(answered('guest'));

    expect(tab.left).toEqual([]);
  });

  it('бросающее хранилище: записки нет и ошибки нет', () => {
    const note = new LeaveNote({
      get sessionStorage(): never {
        throw new Error('SecurityError');
      },
    });

    note.set(ANNA);
    note.clear();
    note.settle(answered('guest'), () => {
      throw new Error('некому уходить');
    });
  });
});
