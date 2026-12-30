import type { DraftStore } from './page-drafts.types';

/** Приставки ключей форм (`page-form-drafts.ts`) и `kept` (`module-kept.ts`). */
const FORMS = 'dmg:draft:';
const KEPT = 'dmg:kept:';

/**
 * Записи `from` — человеку `to`: гость вошёл, набранное остаётся за ним. Своя
 * запись `to` главнее; записи `from` стираются. Звать, пока живых форм нет.
 * @see ./adopt-drafts.test.ts
 */
export const adoptDrafts = (
  store: DraftStore,
  from: string,
  to: string,
): void => {
  if (from === to) return;
  for (const kind of [FORMS, KEPT]) {
    const old = `${kind}${encodeURIComponent(from)}|`;
    const own = `${kind}${encodeURIComponent(to)}|`;
    for (const key of store.keys()) {
      if (!key.startsWith(old)) continue;
      const rest = key.slice(old.length);
      const text = store.read(key);
      const mine = store.read(own + rest);
      // Ключ `kept` без имени — перечень имён модуля: его объединяют.
      if (kind === KEPT && !rest.includes('|')) {
        const names = new Set([...namesIn(mine), ...namesIn(text)]);
        store.write(own + rest, JSON.stringify([...names]));
      } else if (mine === undefined && text !== undefined) {
        store.write(own + rest, text);
      }
      store.remove(key);
    }
  }
};

const namesIn = (text: string | undefined): readonly string[] => {
  try {
    const names: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(names)
      ? names.filter((name) => typeof name === 'string')
      : [];
  } catch {
    return [];
  }
};
