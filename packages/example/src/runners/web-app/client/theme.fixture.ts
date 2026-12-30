/**
 * Подставное окно для темы: система, хранилище (`closed` — бросает),
 * `color-scheme` корня и мета `theme-color` двух тем с условиями системы.
 */
export const themeWindow = ({
  dark = false,
  kept,
  closed = false,
}: {
  dark?: boolean;
  kept?: string;
  closed?: boolean;
} = {}) => {
  const store = new Map(kept === undefined ? [] : [['dmg-theme', kept]]);
  const listeners = new Map<string, (event: unknown) => void>();
  const metas = (['light', 'dark'] as const).map((theme) => ({
    dataset: { theme },
    media: `(prefers-color-scheme: ${theme})`,
  }));
  const style = { colorScheme: '' };
  const query = {
    matches: dark,
    addEventListener: (_: 'change', listener: () => void) => {
      listeners.set('system', listener);
    },
  };
  const storage = () => {
    if (closed) throw new Error('хранилище закрыто');
    return {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
  };
  const browser = {
    get localStorage() {
      return storage();
    },
    matchMedia: () => query,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    document: {
      documentElement: { style },
      querySelectorAll: () => metas,
    },
  } as unknown as Window;
  return {
    browser,
    store,
    style,
    /** `media` мета светлой и тёмной. */
    media: () => metas.map((meta) => meta.media),
    system: (next: boolean) => {
      query.matches = next;
      listeners.get('system')?.(undefined);
    },
    /** Другая вкладка записала в хранилище. */
    written: (key: string | null, value?: string) => {
      if (value === undefined) store.delete('dmg-theme');
      else store.set('dmg-theme', value);
      listeners.get('storage')?.({ key });
    },
  };
};
