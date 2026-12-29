import type { AddressJson } from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type { PageRegionName } from '../client/page-client.types';
import type { PageViewState } from '../view/page-view-state.types';
import type { ModuleEntry, ModuleSlotGiven } from './module.types';
import type { ModuleSlot } from './module-slot';

/** Что связывается: область клиента, место, модули и данное по адресу области. */
export type RegionModulesSpec<Target> = {
  readonly client: Pick<PageClient, 'source'>;
  readonly region: PageRegionName;
  readonly slot: ModuleSlot<Target>;
  readonly entries: readonly ModuleEntry<Target>[];
  given(address: AddressJson): ModuleSlotGiven;
};

/**
 * Область → модуль: модуль выбирает экран области (`address.screen`), а не
 * URL. Отказ, пустая область и экран без модуля освобождают место.
 * @see ./region-modules.test.ts
 */
export class RegionModules<Target> {
  /** Модуль и данное, уже отданные месту. */
  private applied: string | undefined;

  constructor(private readonly spec: RegionModulesSpec<Target>) {}

  /** Следить за областью; возврат — остановить и освободить место. */
  start(): () => void {
    const stop = this.spec.client
      .source(this.spec.region)
      .subscribe((state) => this.apply(state));
    return () => {
      stop();
      this.clear();
    };
  }

  private apply(state: PageViewState): void {
    const { address } = state;
    if (address === undefined || state.status === 'refused') {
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
    const given = this.spec.given(address);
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
