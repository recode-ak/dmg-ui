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
