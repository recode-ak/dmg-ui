import { type AnyAppDef, Def } from 'dmg-core';
import { PlugBindings, type PlugHost } from './plug-bindings';
import type { AnyPlugDef } from './plug-def.types';
import type { ScreenAction } from './screen-action';
import type { AnyScreenDef } from './screen-def.types';
import type { AnyUiModuleDef } from './ui-module-def.types';
import type { NormalizedUiSet, UiSetSpec } from './ui-set-def.types';

export type {
  AnyUiSetDef,
  NormalizedUiSet,
  UiSetSpec,
} from './ui-set-def.types';

/**
 * Манифест набора UI: UI-модули одного доменного приложения. Корень `id`
 * экранов (`UiIds`) и адресов (`AddressCodec`). При построении собирает
 * вклады модулей по местам на экранах (`PlugBindings`): действия экрана с
 * вариантами вкладов берут исполнитель, маршруты UC и каналы.
 */
export class UiSetDef<N extends string = string> extends Def<N> {
  readonly dmg = 'uiSet';
  readonly app: AnyAppDef;
  readonly modules: readonly AnyUiModuleDef[];
  /** Сборка вкладов по местам; ошибка сборки — бросок конструктора. */
  readonly bindings: PlugBindings;

  constructor(spec: UiSetSpec<N>) {
    super(spec);
    this.app = spec.app;
    this.modules = spec.modules;
    this.bindings = new PlugBindings(spec.name, spec.modules);
  }

  /**
   * Действия экрана в этом наборе: свои и варианты вкладов его мест (имя —
   * `<вклад>.<вариант>`); у экрана без вкладов — `def.actions` тот же.
   */
  actionsOf(screen: AnyScreenDef): Readonly<Record<string, ScreenAction>> {
    return this.bindings.actionsOf(screen);
  }

  /** Вклады мест экрана или уведомления в этом наборе; без мест или вкладов — пусто. */
  plugsOf(host: PlugHost): readonly AnyPlugDef[] {
    return this.bindings.plugsOf(host);
  }

  static define<const N extends string>(spec: UiSetSpec<N>): UiSetDef<N> {
    return new UiSetDef<N>(spec);
  }

  normalize(): NormalizedUiSet {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      app: this.app.name,
      modules: this.modules.map((m) => m.name),
    };
  }
}
