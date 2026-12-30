import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModuleGiven,
  type ModuleHost,
} from 'dmg-ui/web-ui';

/** Монтирование рамки с видом: то, что адаптеру нужно от среды рисования. */
export type FrameEngine<Target, View> = {
  mount(
    target: Target,
    props: { view: View; extra: object; first: ModuleGiven; host: ModuleHost },
  ): { update(given: ModuleGiven): void };
  unmount(app: { update(given: ModuleGiven): void }): void | Promise<void>;
};

/** Код модуля поверх монтирования: `show` ставит вид в узел, `update` не пересоздаёт его. */
export const mountedModule = <Target, View>(
  engine: FrameEngine<Target, View>,
  view: View,
  extra: object,
): ModuleCode<Target> => ({
  contract: MODULE_CONTRACT,
  show: (target, first, host) => {
    const app = engine.mount(target, { view, extra, first, host });
    return {
      update: (given) => app.update(given),
      remove: () => engine.unmount(app),
    };
  },
});
