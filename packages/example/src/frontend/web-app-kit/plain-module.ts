import { MODULE_CONTRACT, type ModuleCode } from 'dmg-ui/web-ui';
import { drawScreen } from './plain-draw';
import type { RegionStore } from './region-store';
import type { ScreenModel } from './region-store.types';
import type { StoreOf } from './store-of';

export type Draw = (
  target: HTMLElement,
  model: ScreenModel,
  store: RegionStore,
) => void;

/**
 * Модуль без фреймворка: на каждую смену области разметка строится заново.
 * Бросок отрисовки ловит сам и отдаёт `host.failed` — рамки здесь нет.
 */
export const plainModule = (
  storeAt: StoreOf,
  draw: Draw = drawScreen,
): ModuleCode<HTMLElement> => ({
  contract: MODULE_CONTRACT,
  show(target, given, host) {
    const store = storeAt(given);
    const stop = store.subscribe(() => {
      try {
        draw(target, store.get(), store);
      } catch (error) {
        host.failed(error);
      }
    });
    return { update: () => {}, remove: stop };
  },
});
