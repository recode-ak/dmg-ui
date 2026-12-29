import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModulePages,
} from 'dmg-ui/web-ui';
import { drawScreen, type ScreenActions } from './plain-draw';
import { screenModel } from './screen-model';
import type { ScreenLines, ScreenModel } from './screen-model.types';

export type Draw = (
  target: HTMLElement,
  model: ScreenModel,
  page: ScreenActions,
) => void;

/**
 * Модуль без фреймворка: на каждую смену области разметка правится заново.
 * Бросок отрисовки ловит сам и отдаёт `host.failed` — рамки здесь нет.
 */
export const plainModule = (
  pages: Pick<ModulePages, 'of'>,
  lines: ScreenLines,
  draw: Draw = drawScreen,
): ModuleCode<HTMLElement> => ({
  contract: MODULE_CONTRACT,
  show(target, given, host) {
    const page = pages.of(given);
    const stop = page.source.subscribe((region) => {
      try {
        draw(target, screenModel(region, lines), page);
      } catch (error) {
        host.failed(error);
      }
    });
    return { update: () => {}, remove: stop };
  },
});
