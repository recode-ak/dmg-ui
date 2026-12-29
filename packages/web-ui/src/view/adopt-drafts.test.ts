import { describe, expect, test } from 'bun:test';
import { ModuleKept } from '../module/module-kept';
import { adoptDrafts } from './adopt-drafts';
import { PageMemoryDrafts } from './page-memory-drafts';

// Набранное гостя переходит вошедшему: записи форм и `kept` одного владельца —
// другому.

const formKey = (owner: string) =>
  `dmg:draft:${encodeURIComponent(owner)}|/a|action|publish`;

describe('adoptDrafts', () => {
  test('форма и kept переезжают, записей прежнего не остаётся', () => {
    const store = new PageMemoryDrafts();
    store.write(formKey('guest'), 'набрано');
    new ModuleKept(store, 'guest', 'news').keep('text', 'моё');

    adoptDrafts(store, 'guest', 'u-1');

    expect(store.read(formKey('u-1'))).toBe('набрано');
    expect(new ModuleKept(store, 'u-1', 'news').all()).toEqual({ text: 'моё' });
    expect(store.keys().filter((key) => key.includes('guest'))).toEqual([]);
  });

  test('своя запись главнее, запись прежнего стирается', () => {
    const store = new PageMemoryDrafts();
    store.write(formKey('guest'), 'гостя');
    store.write(formKey('u-1'), 'своё');
    new ModuleKept(store, 'guest', 'news').keep('text', 'гостя');
    new ModuleKept(store, 'u-1', 'news').keep('text', 'своё');

    adoptDrafts(store, 'guest', 'u-1');

    expect(store.read(formKey('u-1'))).toBe('своё');
    expect(new ModuleKept(store, 'u-1', 'news').all()).toEqual({
      text: 'своё',
    });
    expect(store.keys()).toHaveLength(3);
  });

  test('перечни имён объединяются', () => {
    const store = new PageMemoryDrafts();
    new ModuleKept(store, 'guest', 'news').keep('first', 1);
    new ModuleKept(store, 'u-1', 'news').keep('second', 2);

    adoptDrafts(store, 'guest', 'u-1');

    expect(new ModuleKept(store, 'u-1', 'news').all()).toEqual({
      first: 1,
      second: 2,
    });
  });

  test('владелец с тем же началом имени не задет', () => {
    const store = new PageMemoryDrafts();
    store.write(formKey('guest2'), 'чужое');
    new ModuleKept(store, 'guest2', 'news').keep('text', 'чужое');

    adoptDrafts(store, 'guest', 'u-1');

    expect(store.read(formKey('guest2'))).toBe('чужое');
    expect(new ModuleKept(store, 'guest2', 'news').all()).toEqual({
      text: 'чужое',
    });
    expect(store.keys()).toHaveLength(3);
  });

  test('тот же владелец — записи на месте', () => {
    const store = new PageMemoryDrafts();
    store.write(formKey('u-1'), 'своё');

    adoptDrafts(store, 'u-1', 'u-1');

    expect(store.read(formKey('u-1'))).toBe('своё');
  });
});
