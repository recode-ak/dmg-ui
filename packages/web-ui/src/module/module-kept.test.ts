import { describe, expect, test } from 'bun:test';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import { ModuleKept } from './module-kept';

describe('ModuleKept', () => {
  test('значение лежит по ключу имени; все имена возвращаются', () => {
    const store = new PageMemoryDrafts();
    const kept = new ModuleKept(store, 'o', 'profile');

    kept.keep('open', true);
    kept.keep('note', { text: 'ещё' });

    expect(store.read('dmg:kept:o|profile|open')).toBe('true');
    expect(new ModuleKept(store, 'o', 'profile').all()).toEqual({
      open: true,
      note: { text: 'ещё' },
    });
  });

  test('undefined стирает, без следа перечня', () => {
    const store = new PageMemoryDrafts();
    const kept = new ModuleKept(store, 'o', 'profile');
    kept.keep('open', true);

    kept.keep('open', undefined);

    expect(kept.all()).toEqual({});
    expect(store.read('dmg:kept:o|profile')).toBeUndefined();
    expect(store.read('dmg:kept:o|profile|open')).toBeUndefined();
  });

  test('другой модуль и другой человек чужого не видят', () => {
    const store = new PageMemoryDrafts();
    new ModuleKept(store, 'o', 'profile').keep('open', true);

    expect(new ModuleKept(store, 'o', 'todo').all()).toEqual({});
    expect(new ModuleKept(store, 'other', 'profile').all()).toEqual({});
  });

  test('`|` во владельце ключи чужих не пересекает', () => {
    const store = new PageMemoryDrafts();
    new ModuleKept(store, 'o|todo', 'note').keep('open', true);

    expect(new ModuleKept(store, 'o', 'todo').all()).toEqual({});
    expect(store.read('dmg:kept:o%7Ctodo|note|open')).toBe('true');
  });

  test('мусор вместо значения и перечня — без броска', () => {
    const store = new PageMemoryDrafts();
    const kept = new ModuleKept(store, 'o', 'profile');
    kept.keep('open', true);
    store.write('dmg:kept:o|profile|open', '{');
    expect(kept.all()).toEqual({});
    expect(store.read('dmg:kept:o|profile|open')).toBeUndefined();
    expect(store.read('dmg:kept:o|profile')).toBeUndefined();

    store.write('dmg:kept:o|profile', 'мусор');
    expect(kept.all()).toEqual({});
  });

  test.each([
    ['функция', () => 1],
    ['BigInt', 1n],
  ])('%s — бросок без значения в тексте', (_name, value) => {
    const kept = new ModuleKept(new PageMemoryDrafts(), 'o', 'profile');

    expect(() => kept.keep('open', value)).toThrow(
      'ModuleHost.keep: значение не сериализуется в JSON',
    );
  });
});
