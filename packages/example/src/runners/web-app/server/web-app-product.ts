import { resolve } from 'node:path';
import { WEB_PATHS } from '../../web/common/web.const';
import { ClientBundle } from '../../web/server/client-bundle';
import type { WebAssets, WebProduct } from '../../web/server/web-server.types';
import { APP_BRAND } from '../app-brand.const';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { LOST_WORDS } from '../lost-words.const';
import type { SignIn } from '../sign-in/sign-in.types';
import { webAppCodes } from '../web-app-codes';
import { contentHash } from './page-files';
import { pageInstall } from './page-install';
import { START_PAGE } from './start-page.const';
import { SvelteBuild } from './svelte-build';
import { themeScript } from './theme-script';
import { webAppFonts } from './web-app-fonts';

/** Точки входа клиента: с учебными кнопками и с входом через Telegram. */
const ENTRY = resolve(import.meta.dir, '../client/main.ts');
const TELEGRAM_ENTRY = resolve(import.meta.dir, '../client/main-telegram.ts');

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
 * расстановка, затем компоненты, — файлы шрифта и установка на телефон.
 * `files` подменяет исходники сборки по пути — этим пользуются тесты.
 */
export const webAppAssets = async (
  files?: Readonly<Record<string, string>>,
  entry: string = ENTRY,
): Promise<WebAssets> => {
  const svelte = new SvelteBuild();
  const bundle = await ClientBundle.build({
    entry,
    ...(files === undefined ? {} : { files }),
    split: { plugins: [svelte.plugin()] },
  });
  const found = ClientBundle.violations(bundle);
  if (found.length > 0) {
    throw new Error(`Сборка клиента нарушает границы: ${found.join('; ')}`);
  }
  const [first, ...chunks] = bundle.chunks ?? [];
  if (first === undefined) throw new Error('Сборка клиента без входа');
  const sheets = await Promise.all(SHEETS.map((path) => Bun.file(path).text()));
  const fonts = await webAppFonts();
  // Сначала адреса шрифтов, затем хеш стилей: новый шрифт — новый лист.
  const styles = fonts.reduce(
    (text, { name, path }) =>
      text.replaceAll(`${WEB_PATHS.fonts}${name}`, path),
    [...sheets, svelte.styles()].join('\n'),
  );
  const install = await pageInstall({
    name: APP_BRAND.name,
    icon: resolve(import.meta.dir, APP_BRAND.icon),
    paper: APP_BRAND.paper,
    styles,
    words: LOST_WORDS,
  });
  return {
    ...install,
    theme: await themeScript(),
    title: APP_BRAND.name,
    code: bundle.code,
    styles,
    entry: `/${first.path}`,
    sheet: `/_app-${contentHash(styles)}.css`,
    fonts,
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

const telegramAssets = () => webAppAssets(undefined, TELEGRAM_ENTRY);

/** То же с настоящим входом: и сервер, и клиент. */
export const webAppSignInProduct = (signIn: SignIn): WebProduct => ({
  ...WEB_APP_PRODUCT,
  assets: telegramAssets,
  signIn,
});
