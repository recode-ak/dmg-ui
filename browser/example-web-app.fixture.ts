import { MemoryLogger } from 'dmg-core/testing';
import { WebServer } from '../packages/example/src/runners/web/server/web-server';
import type {
  WebAssets,
  WebServerHandle,
} from '../packages/example/src/runners/web/server/web-server.types';
import {
  WEB_APP_PRODUCT,
  webAppAssets,
} from '../packages/example/src/runners/web-app/server/web-app-product';
import type { BrowserPage } from './browser-page';

/** Подмены сборки клиента. */
export type ExampleWebAppSetup = {
  readonly files?: Readonly<Record<string, string>>;
  readonly flaky?: string;
  /** Задержка команд на сервере, мс. */
  readonly delayMs?: number;
  /** Сервер без файлов шрифта. */
  readonly fontless?: true;
};

/** Сервер web-приложения учебного проекта на свободном порту. */
export class ExampleWebAppFixture {
  private port = 0;

  private constructor(
    private server: WebServerHandle,
    readonly assets: WebAssets,
    private readonly serve: (port: number) => Promise<WebServerHandle>,
  ) {}

  /**
   * `dataDir` — каталог данных (в тестах временный); `files` — подмена
   * исходников клиента по пути, `flaky` — вход куска, отдаваемого через раз.
   */
  static async start(
    dataDir: string,
    { files, flaky, delayMs = 0, fontless }: ExampleWebAppSetup = {},
  ): Promise<ExampleWebAppFixture> {
    const bundled = await webAppAssets(files);
    const built = fontless ? { ...bundled, fonts: [] } : bundled;
    const assets =
      flaky === undefined
        ? built
        : {
            ...built,
            chunks: built.chunks?.map((chunk) =>
              chunk.entryPoint?.endsWith(flaky)
                ? { ...chunk, flaky: true }
                : chunk,
            ),
          };
    const product = { ...WEB_APP_PRODUCT, assets: async () => assets };
    const serve = (port: number) =>
      WebServer.start({
        port,
        dataDir,
        delayMs,
        logger: new MemoryLogger(),
        product,
      });
    return new ExampleWebAppFixture(await serve(0), assets, serve);
  }

  /**
   * Сервер закрывает все соединения и поднимается на том же порту и каталоге:
   * пропуска вкладок годны, они переподключаются сами.
   */
  async restart(): Promise<void> {
    await this.halt();
    await this.resume();
  }

  /** Сервер выключен; порт запомнен для `resume`. */
  async halt(): Promise<void> {
    this.port = this.server.port;
    await this.server.stop();
  }

  /** Поднять выключенный `halt` сервер на том же порту и каталоге. */
  async resume(): Promise<void> {
    this.server = await this.serve(this.port);
  }

  get origin(): string {
    return `http://127.0.0.1:${this.server.port}`;
  }

  /** Путь куска раздела по исходному файлу его входа. */
  chunkOf(source: string): string {
    const found = this.assets.chunks?.find((chunk) =>
      chunk.entryPoint?.endsWith(source),
    );
    if (found === undefined) throw new Error(`нет куска ${source}`);
    return `/${found.path}`;
  }

  /** Вход как человек формой шапки и открытие адреса приложения; `key: null` — остаться гостем. */
  async open(
    page: BrowserPage,
    path = '/',
    key: string | null = 'anna',
  ): Promise<void> {
    // Широкое окно: у окна по умолчанию боковая область скрывала бы основную.
    await page.view({ width: 1280, height: 800, theme: 'light' });
    await page.goto(this.origin);
    if (key !== null) {
      await page.clickToLoad(`form[action="/_enter/${key}"] button`);
    }
    if (path !== '/' || key === null) {
      await page.goto(`${this.origin}${path}`);
    }
  }

  stop(): Promise<void> {
    return this.server.stop();
  }
}
