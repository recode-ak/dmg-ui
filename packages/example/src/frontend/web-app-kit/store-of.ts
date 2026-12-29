import type { ModuleGiven, ModulePages } from 'dmg-ui/web-ui';
import { RegionStore } from './region-store';
import type { ScreenLines } from './region-store.types';

/** Модель области, в которой показан модуль. */
export type StoreOf = (given: ModuleGiven) => RegionStore;

export const storeOf =
  (pages: Pick<ModulePages, 'of'>, lines: ScreenLines): StoreOf =>
  (given) =>
    new RegionStore(pages.of(given), lines);
