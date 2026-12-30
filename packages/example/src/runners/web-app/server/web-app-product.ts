import { resolve } from 'node:path';
import { ClientBundle } from '../../web/server/client-bundle';
import type { WebAssets, WebProduct } from '../../web/server/web-server.types';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { START_PAGE } from './start-page.const';
import { SvelteBuild } from './svelte-build';
import { webAppFonts } from './web-app-fonts';

const ENTRY = resolve(import.meta.dir, '../client/main.ts');

/** Детали пакета берутся входом, как у продукта; затем раскладка и своё. */
const SHEETS = [
  Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
  resolve(import.meta.dir, '../page-kit/page.css'),
  resolve(import.meta.dir, '../client/app.css'),
];

/** Кусок вида этого раздела отдаётся через раз: показать отказ загрузки. */
const FLAKY_SOURCE = 'runners/web-app/modules/missing/index.ts';

/**
 * Клиент web-приложения: входной кусок, куски разделов, стили — детали,
 * расстановка, затем компоненты — и файлы шрифта.
 * `files` подменяет исходники сборки по пути — этим пользуются тесты.
 */
export const webAppAssets = async (
  files?: Readonly<Record<string, string>>,
): Promise<WebAssets> => {
  const svelte = new SvelteBuild();
  const bundle = await ClientBundle.build({
    entry: ENTRY,
    ...(files === undefined ? {} : { files }),
    split: { plugins: [svelte.plugin()] },
  });
  const found = ClientBundle.violations(bundle);
  if (found.length > 0) {
    throw new Error(`Сборка клиента нарушает границы: ${found.join('; ')}`);
  }
  const [, ...chunks] = bundle.chunks ?? [];
  const sheets = await Promise.all(SHEETS.map((path) => Bun.file(path).text()));
  return {
    code: bundle.code,
    styles: [...sheets, svelte.styles()].join('\n'),
    fonts: await webAppFonts(),
    chunks: chunks.map(({ path, code, entryPoint }) => ({
      path,
      code,
      ...(entryPoint === undefined ? {} : { entryPoint }),
      flaky: entryPoint?.includes(FLAKY_SOURCE) ?? false,
    })),
  };
};

/** Приложение сервера: разделы на Svelte, React и без фреймворка. */
export const WEB_APP_PRODUCT: WebProduct = {
  app: ExampleWebAppUiAppDef,
  codes: webAppCodes,
  links: [],
  assets: () => webAppAssets(),
  open: true,
  page: START_PAGE,
};
