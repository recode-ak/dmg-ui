import { InProcEventBus, type Logger } from 'dmg-core/app';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { ExampleWebAppUiAppDef } from '../../web-app/example-web-app.ui-app';
import type { PageAssets } from '../../web-app/server/page-assets';
import type { PageInstall } from '../../web-app/server/page-install';
import { type PagePasses, servePage } from '../../web-app/server/page-server';
import { PLACES } from './runner-web.const';

export type SmallestStandSpec = {
  readonly dataDir: string;
  /** Единственный человек стенда: его и должны называть пропуска. */
  readonly person: string;
  readonly passes: PagePasses;
  readonly assets: PageAssets;
  readonly install?: PageInstall;
  readonly port: number;
  readonly logger: Logger;
};

/**
 * Наименьший клиент web-приложения на `page-server.ts` с учебным доменом —
 * стенд браузерных сценариев: им из учебного проекта видны только серверы.
 */
export const serveSmallestStand = (spec: SmallestStandSpec) => {
  const { logger, person } = spec;
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: spec.dataDir, users: [person] },
    context,
  );
  return servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    callers: example.callers,
    places: PLACES,
    logger,
    passes: spec.passes,
    assets: spec.assets,
    ...(spec.install === undefined ? {} : { install: spec.install }),
    title: 'Задачи',
    port: spec.port,
    off: () => {},
  });
};
