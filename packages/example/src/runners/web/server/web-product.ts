import { exampleCodes } from '../../example-codes';
import { examplePagesRoutes } from '../example-pages.routes';
import { ExamplePagesUiAppDef } from '../example-pages.ui-app';
import { ClientBundle } from './client-bundle';
import { STYLES_FILE } from './web-server.const';
import type { WebAssets, WebProduct } from './web-server.types';

/** Клиент раннера web: один файл без кусков и стили из файла. */
const pagesAssets = async (): Promise<WebAssets> => {
  const bundle = await ClientBundle.build();
  const found = ClientBundle.violations(bundle);
  if (found.length > 0) {
    throw new Error(`Сборка клиента нарушает границы: ${found.join('; ')}`);
  }
  return { code: bundle.code, styles: await Bun.file(STYLES_FILE).text() };
};

/** Раннер web на страницах — приложение сервера по умолчанию. */
export const PAGES_PRODUCT: WebProduct = {
  app: ExamplePagesUiAppDef,
  codes: (app) => exampleCodes({}, app),
  links: examplePagesRoutes,
  assets: pagesAssets,
};
