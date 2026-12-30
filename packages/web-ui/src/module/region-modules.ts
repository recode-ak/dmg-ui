import type { AddressJson } from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type { PageRegionName } from '../client/page-client.types';
import type { PageViewState } from '../view/page-view-state.types';
import type { ViewSource } from '../view/view-source.types';
import type { AppGiven, ModuleEntry, ModuleSlotGiven } from './module.types';
import type { ModuleSlot } from './module-slot';

/** Что связывается: область клиента, место, модули, данное приложения и адреса. */
export type RegionModulesSpec<Target> = {
  readonly client: Pick<PageClient, 'source'>;
  readonly region: PageRegionName;
  readonly slot: ModuleSlot<Target>;
  readonly entries: readonly ModuleEntry<Target>[];
  /** Смена значения — `update` показанному модулю, узел тот же. */
  readonly app: ViewSource<AppGiven>;
  at(address: AddressJson): ModuleSlotGiven['at'];
};

/**
 * Область → модуль: модуль выбирает экран области (`address.screen`), а не
 * URL. Отказ, пустая область и экран без модуля освобождают место.
 * @see ./region-modules.test.ts
 */
export class RegionModules<Target> {
  /** Модуль и данное, уже отданные месту. */
  private applied: string | undefined;
  /** Последнее состояние области. */
  private state: PageViewState | undefined;

  constructor(private readonly spec: RegionModulesSpec<Target>) {}

  /** Следить за областью; возврат — остановить и освободить место. */
  start(): () => void {
    const stopRegion = this.spec.client
      .source(this.spec.region)
      .subscribe((state) => {
        this.state = state;
        this.apply();
      });
    // Подписка зовёт слушателя сразу: то же данное место второй раз не получит.
    const stopApp = this.spec.app.subscribe(() => this.apply());
    return () => {
      stopRegion();
      stopApp();
      this.clear();
    };
  }

  private apply(): void {
    const { state } = this;
    const address = state?.address;
    if (address === undefined || state?.status === 'refused') {
      this.clear();
      return;
    }
    // `id` экрана — `<набор>/<модуль>/<экран>`.
    const name = address.screen.split('/')[1];
    const entry = this.spec.entries.find((e) => e.passport.name === name);
    if (entry === undefined) {
      this.clear();
      return;
    }
    const given = { app: this.spec.app.get(), at: this.spec.at(address) };
    const next = JSON.stringify([entry.passport.name, given]);
    if (next === this.applied) return;
    this.applied = next;
    this.spec.slot.put(entry, given);
  }

  private clear(): void {
    this.applied = undefined;
    this.spec.slot.clear();
  }
}
