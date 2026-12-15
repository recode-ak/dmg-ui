import * as v from 'valibot';
import { DataPath } from '../manifest/data-path';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import { Address } from './address';

export type { ExitParamsFrom } from './exit-address.types';

/**
 * Цель исхода по данным выхода: экран статичен, параметры адреса — из `data`
 * выхода по путям `from` (ключ — параметр экрана). Строится
 * `ScreenDef.atExit`; адрес собирает `ExitTargets`, когда выход случился.
 * Что пути ведут к полям данных выхода, а ключи — к параметрам экрана,
 * сверяет граф (UI-49).
 */
export class ExitAddress<D extends AnyScreenDef = AnyScreenDef> {
  readonly screen: D;
  readonly from: Readonly<Record<string, string>>;

  constructor(screen: D, from: Readonly<Record<string, string>>) {
    this.screen = screen;
    this.from = { ...from };
  }

  /**
   * Адрес по данным выхода: значение каждого пути — в свой параметр, нет
   * поля — параметра нет. Параметры не по схеме экрана (в том числе нет
   * обязательного) — `undefined`, без броска: данные пришли извне Def.
   */
  address(data: unknown): Address<D> | undefined {
    const params: Record<string, unknown> = {};
    for (const [param, path] of Object.entries(this.from)) {
      const value = DataPath.value(data, path);
      if (value !== undefined) params[param] = value;
    }
    const parsed = v.safeParse(this.screen.params, params);
    return parsed.success
      ? new Address(this.screen, parsed.output as Address<D>['params'])
      : undefined;
  }
}
