import type { GraphApp } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing';
import { UiGraphProvider } from 'dmg-ui/graph';
import { PageGraphProvider } from 'dmg-ui/web-ui';
import { ExampleWebAppUiSetDef } from '../../platform/ui';
import { EXAMPLE_CHANNELS } from '../example-arch.const';
import { exampleWebAppRoutes } from './example-web-app.routes';
import { ExampleWebAppUiAppDef } from './example-web-app.ui-app';

/**
 * Вход графа учебного web-приложения: поставщик `dmg-ui` и поставщик
 * страничного канала с маршрутами; модулей граф не видит.
 * @see ./example-web-app.arch.test.ts
 */
export const ExampleWebAppGraph: GraphApp = {
  def: ExampleAppDef,
  providers: [
    new UiGraphProvider({
      set: ExampleWebAppUiSetDef,
      apps: [ExampleWebAppUiAppDef],
      channels: EXAMPLE_CHANNELS,
    }),
    new PageGraphProvider({
      apps: [{ app: ExampleWebAppUiAppDef, routes: exampleWebAppRoutes }],
    }),
  ],
};

export default ExampleWebAppGraph;
