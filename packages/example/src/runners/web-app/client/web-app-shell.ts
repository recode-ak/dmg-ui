import { CoreErrors } from 'dmg-core';
import { AddressCodec, type AddressJson } from 'dmg-ui';
import {
  type AppGiven,
  type ModuleEntry,
  type ModuleSlot,
  type ModuleSlotGiven,
  type PageClient,
  type PageRegionName,
  type PageSession,
  PageUrls,
  type PageViewState,
  RegionModules,
  type ViewSource,
} from 'dmg-ui/web-ui';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { exampleWebAppPlacements } from '../example-web-app.placements';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import type { Viewer } from './menu-of';

/** Полоса над областью: закрыть и сказать, когда показывать модуль нечего. */
export type RegionBar = {
  readonly region: PageRegionName;
  readonly open: boolean;
  readonly closable: boolean;
  readonly note: string | undefined;
};

export type WebAppShellSpec = {
  readonly client: Pick<
    PageClient,
    'route' | 'openLink' | 'close' | 'source' | 'session'
  >;
  readonly entries: readonly ModuleEntry<HTMLElement>[];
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

  /** Данное приложения модулям — из связи и контекста клиента. */
  readonly app: ViewSource<AppGiven>;

  constructor(private readonly spec: WebAppShellSpec) {
    this.app = {
      get: () => WebAppShell.appOf(spec.client.session().get()),
      subscribe: (listener) =>
        spec.client
          .session()
          .subscribe((session) => listener(WebAppShell.appOf(session))),
    };
  }

  /** Кто смотрит: по нему меню. */
  viewer(): Viewer {
    return WebAppShell.viewerOf(this.spec.client.session().get());
  }

  /** Кто смотрит — сейчас и на каждую смену связи и контекста. */
  watchViewer(listener: (viewer: Viewer) => void): () => void {
    return this.spec.client
      .session()
      .subscribe((session) => listener(WebAppShell.viewerOf(session)));
  }

  private static viewerOf({ context }: PageSession): Viewer {
    if (context.subject === undefined) return { roles: [] };
    const subject = exampleSubjectWire.revive(context.subject);
    return {
      uuid: subject.uuid,
      roles: subject.hasRole('admin') ? ['admin'] : [],
    };
  }

  /** Тема пока одна. */
  private static appOf({ link, context }: PageSession): AppGiven {
    const { locale, timeZone, readOnly, delegate, subject } = context;
    return {
      locale,
      timeZone,
      theme: 'light',
      link,
      readOnly,
      own: { delegate, ...(subject === undefined ? {} : { subject }) },
    };
  }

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
      app: this.app,
      at: (address) => this.at(region, address),
    }).start();

  at(region: PageRegionName, json: AddressJson): ModuleSlotGiven['at'] {
    const address = this.codec.decode(json);
    const href = address.ok ? this.urls.url(address.value) : undefined;
    return { kind: 'page', region, href: href ?? '/' };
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
    const guest = this.app.get().own?.subject === undefined;
    if (guest && refusal?.code === CoreErrors.UNAUTHORIZED.code) return CLOSED;
    return state.note ?? refusal?.text;
  }
}
