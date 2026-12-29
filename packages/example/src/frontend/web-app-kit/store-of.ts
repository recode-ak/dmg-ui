import type { ModuleGiven, ModulePages } from 'dmg-ui/web-ui';
import { RegionStore } from './region-store';
import type { ScreenLines } from './region-store.types';

/** Модель области, в которой показан модуль. */
export type StoreOf = (given: ModuleGiven) => RegionStore;

/** Эти модули живут в областях страницы, не в местах на чужом экране. */
export const storeOf =
  (pages: Pick<ModulePages, 'at'>, lines: ScreenLines): StoreOf =>
  (given) => {
    if (given.at.kind !== 'page') {
      throw new Error('Модуль показывается только в области страницы');
    }
    return new RegionStore(pages.at(given.at.region), lines);
  };
