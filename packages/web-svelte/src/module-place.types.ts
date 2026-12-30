import type {
  ModuleGiven,
  ModuleHost,
  ModuleSlot,
  PageClock,
  PageDrafts,
} from 'dmg-ui/web-ui';

/** Что получает вид модуля: данное каркаса и хозяина показа. */
export type ModuleViewProps = {
  readonly given: ModuleGiven;
  readonly host: ModuleHost;
};

export type ModulePlaceTexts = {
  readonly loading: string;
  readonly failed: string;
  readonly retry: string;
  /** Связи нет, код не запрошен. */
  readonly waiting: string;
  /** То же, но потому что кончился вход. */
  readonly signedOut: string;
  /** Код едет дольше срока. */
  readonly slow: string;
};

/** Что место говорит человеку; `retry` — есть ли кнопка и нажимается ли. */
export type ModulePlaceNote = {
  readonly text: string;
  readonly retry?: { readonly disabled: boolean };
};

/** Место модуля в разметке каркаса. */
export type ModulePlaceProps = {
  /**
   * Связать созданное место с тем, что в него ставит (`RegionModules.start`);
   * возврат зовётся при уходе места из разметки. Один раз на жизнь узла.
   */
  connect(slot: ModuleSlot<HTMLElement>): () => void;
  go(href: string): void;
  faults(module: string, error: unknown): void;
  readonly clock?: PageClock;
  /** Где лежит набранное модулей (`ModuleHost.keep`); нет — в памяти места. */
  readonly drafts?: PageDrafts;
  readonly limitMs?: number;
  /** Перезагрузка страницы; по умолчанию — браузерная. */
  reload?(): void;
  readonly texts?: ModulePlaceTexts;
};
