import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModulePages,
} from 'dmg-ui/web-ui';
import { screenModel } from '../screen-model';
import type { ScreenDraws, ScreenModel } from '../screen-model.types';
import { ScreenSession } from '../screen-session';
import { drawScreen, type ScreenActions } from './plain-draw';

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
  draws: ScreenDraws,
  draw: Draw = drawScreen,
): ModuleCode<HTMLElement> => ({
  contract: MODULE_CONTRACT,
  show(target, given, host) {
    const session = ScreenSession.of(pages.of(given));
    const stop = session.source.subscribe((region) => {
      try {
        draw(target, screenModel(region, draws), session);
      } catch (error) {
        host.failed(error);
      }
    });
    return { update: () => {}, remove: stop };
  },
});
