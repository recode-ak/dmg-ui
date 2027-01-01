import { InProcEventBus, type Logger } from 'dmg-core/app';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { ExampleWebAppUiAppDef } from '../../web-app/example-web-app.ui-app';
import type { PageAssets } from '../../web-app/server/page-assets';
import type { PageInstall } from '../../web-app/server/page-install';
import { type PagePasses, servePage } from '../../web-app/server/page-server';
import { SHELL_WORDS } from '../../web-app/smallest/shell-texts.const';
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
  /** Вход через Telegram, здоровье и задержка перед вызовом — испытаниям сервера. */
  readonly signIn?: Parameters<typeof servePage>[0]['signIn'];
  readonly health?: () => Promise<boolean>;
  readonly beforeCall?: () => Promise<void>;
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
  const api = new ApiAppDispatch(example.api);
  const { beforeCall, signIn, health } = spec;
  return servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch:
        beforeCall === undefined
          ? api
          : {
              dispatch: async (request) => {
                await beforeCall();
                return api.dispatch(request);
              },
            },
      context,
    }),
    callers: example.callers,
    places: PLACES,
    logger,
    passes: spec.passes,
    assets: spec.assets,
    ...(spec.install === undefined ? {} : { install: spec.install }),
    title: 'Задачи',
    wait: SHELL_WORDS,
    port: spec.port,
    ...(signIn === undefined ? {} : { signIn }),
    ...(health === undefined ? {} : { health }),
    off: () => {},
  });
};
