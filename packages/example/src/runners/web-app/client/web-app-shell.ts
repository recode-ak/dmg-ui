import { CoreErrors } from 'dmg-core';
import { AddressCodec, type AddressJson } from 'dmg-ui';
import {
  type AppGiven,
  type ModuleEntry,
  type ModuleSlot,
  type ModuleSlotGiven,
  type PageClient,
  type PageRegionName,
  PageUrls,
  type PageViewState,
  RegionModules,
} from 'dmg-ui/web-ui';
import { exampleWebAppPlacements } from '../example-web-app.placements';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';

/** Полоса над областью: закрыть и сказать, когда показывать модуль нечего. */
export type RegionBar = {
  readonly region: PageRegionName;
  readonly open: boolean;
  readonly closable: boolean;
  readonly note: string | undefined;
};

export type WebAppShellSpec = {
  readonly client: Pick<PageClient, 'route' | 'openLink' | 'close' | 'source'>;
  readonly entries: readonly ModuleEntry<HTMLElement>[];
  readonly app: AppGiven;
  /** Сбой перехода или модуля: только факт, без данных. */
  fault(): void;
};

const REGIONS: readonly PageRegionName[] = ['main', 'side', 'modal'];

const CLOSED = 'Войди, чтобы открыть';

/** Правила каркаса: переходы, данное модулям, полосы областей. */
export class WebAppShell {
  private readonly urls = new PageUrls({
    app: ExampleWebAppUiAppDef,
    routes: exampleWebAppRoutes,
  });
  private readonly codec = new AddressCodec(ExampleWebAppUiAppDef.set);

  constructor(private readonly spec: WebAppShellSpec) {}

  readonly fault = (): void => this.spec.fault();

  /** Переход по адресу страницы: экран с размещением — в свою область. */
  readonly follow = async (href: string): Promise<void> => {
    const address = this.urls.parse(href);
    const placed =
      address.ok &&
      exampleWebAppPlacements.some(
        (placement) => placement.screen === address.value.screen,
      );
    try {
      await (address.ok && placed
        ? this.spec.client.openLink(this.codec.encode(address.value))
        : this.spec.client.route(href));
    } catch {
      this.spec.fault();
    }
  };

  readonly close = (region: PageRegionName): void => {
    if (region !== 'main') this.spec.client.close(region);
  };

  /** Связать место с областью; возврат — отвязать. */
  readonly connect = (
    region: PageRegionName,
    slot: ModuleSlot<HTMLElement>,
  ): (() => void) =>
    new RegionModules({
      client: this.spec.client,
      region,
      slot,
      entries: this.spec.entries,
      given: (address) => this.given(region, address),
    }).start();

  given(region: PageRegionName, json: AddressJson): ModuleSlotGiven {
    const address = this.codec.decode(json);
    const href = address.ok ? this.urls.url(address.value) : undefined;
    return {
      app: this.spec.app,
      at: { kind: 'page', region, href: href ?? '/' },
    };
  }

  bars(): readonly RegionBar[] {
    return REGIONS.map((region) =>
      this.bar(region, this.spec.client.source(region).get()),
    );
  }

  /** Полосы на каждую смену любой области. */
  watch(listener: (bars: readonly RegionBar[]) => void): () => void {
    const stops = REGIONS.map((region) =>
      this.spec.client.source(region).subscribe(() => listener(this.bars())),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }

  private bar(region: PageRegionName, state: PageViewState): RegionBar {
    const gone = state.status === 'empty' || state.status === 'refused';
    return {
      region,
      open: state.status !== 'empty',
      closable: region !== 'main',
      note: gone ? this.note(state) : undefined,
    };
  }

  /** Почему показывать нечего; гостю на закрытое — не отказ домена, а что делать. */
  private note(state: PageViewState): string | undefined {
    const { refusal } = state.view ?? {};
    const guest = this.spec.app.own?.subject === undefined;
    if (guest && refusal?.code === CoreErrors.UNAUTHORIZED.code) return CLOSED;
    return state.note ?? refusal?.text;
  }
}
