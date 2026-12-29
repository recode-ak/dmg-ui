import { describe, expect, test } from 'bun:test';
import { PageBrowserDrafts } from './page-browser-drafts';
import type { PageBrowserStorageWindow } from './page-browser-drafts.types';

/** `sessionStorage` поверх карты; `broken` — каждый вызов бросает. */
const storage = () => {
  const records = new Map<string, string>();
  // `full` — переполнение: бросает только запись.
  const state = { broken: false, full: false };
  const check = () => {
    if (state.broken) throw new Error('QuotaExceededError');
  };
  const window: PageBrowserStorageWindow = {
    sessionStorage: {
      getItem: (key) => {
        check();
        return records.get(key) ?? null;
      },
      setItem: (key, value) => {
        check();
        if (state.full) throw new Error('QuotaExceededError');
        records.set(key, value);
      },
      removeItem: (key) => {
        check();
        records.delete(key);
      },
    },
  };
  return { window, records, state };
};

describe('PageBrowserDrafts', () => {
  test('пишет, читает и стирает в хранилище окна', () => {
    const { window, records } = storage();
    const drafts = new PageBrowserDrafts(window);

    drafts.write('a', '1');

    expect(records.get('a')).toBe('1');
    expect(new PageBrowserDrafts(window).read('a')).toBe('1');
    expect(drafts.lasting).toBe(true);
    drafts.remove('a');
    expect(drafts.read('a')).toBeUndefined();
    expect(records.size).toBe(0);
  });

  test('бросок записи: дальше память, прежнее не теряется', () => {
    const { window, state } = storage();
    const drafts = new PageBrowserDrafts(window);
    drafts.write('a', '1');
    state.broken = true;

    drafts.write('b', '2');

    expect(drafts.lasting).toBe(false);
    expect(drafts.read('a')).toBe('1');
    expect(drafts.read('b')).toBe('2');
  });

  test('бросок чтения и стирания — без броска наружу', () => {
    const { window, state } = storage();
    const drafts = new PageBrowserDrafts(window);
    state.broken = true;

    expect(drafts.read('a')).toBeUndefined();
    drafts.remove('a');
    expect(drafts.lasting).toBe(false);
  });

  test('бросает само обращение к хранилищу', () => {
    const window = {
      get sessionStorage(): PageBrowserStorageWindow['sessionStorage'] {
        throw new Error('SecurityError');
      },
    };
    const drafts = new PageBrowserDrafts(window);

    expect(drafts.lasting).toBe(false);
    drafts.write('a', '1');
    expect(drafts.read('a')).toBe('1');
  });

  test('переполнение: стирание доходит до хранилища', () => {
    const { window, records, state } = storage();
    const drafts = new PageBrowserDrafts(window);
    drafts.write('a', '1');
    state.full = true;
    drafts.write('b', '2');

    drafts.remove('a');

    expect(records.has('a')).toBe(false);
  });

  test('неудачная запись стирает прежнюю под этим ключом', () => {
    const { window, records, state } = storage();
    const drafts = new PageBrowserDrafts(window);
    drafts.write('a', 'старое');
    drafts.write('b', 'старое');
    state.full = true;

    drafts.write('a', 'новое');
    drafts.write('b', 'новое');

    expect(records.size).toBe(0);
    expect(drafts.read('a')).toBe('новое');
  });

  test('прочитанное из хранилища не пропадает после отказа', () => {
    const { window, state } = storage();
    new PageBrowserDrafts(window).write('a', '1');
    const drafts = new PageBrowserDrafts(window);
    expect(drafts.read('a')).toBe('1');

    state.broken = true;

    expect(drafts.read('a')).toBe('1');
  });
});
