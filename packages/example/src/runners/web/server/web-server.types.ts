import type { ExampleUser } from 'dmg-core/testing/example';
import type { AnyUiAppDef, AppCodeLoaders } from 'dmg-ui';
import type { ServerContext, UcDispatch } from 'dmg-ui/server';
import type { PageLogger, PageRouteDef } from 'dmg-ui/web-ui';

/** Запуск сервера примера: порт (0 — свободный), каталог данных, задержка, лог и порт ожидания. */
export type WebServerSpec = {
  readonly port: number;
  readonly dataDir: string;
  readonly delayMs: number;
  readonly logger: PageLogger;
  /** Владелец процесса: файл пропусков чужого владельца отвергается; нет — проверки нет. */
  readonly uid?: number;
  /** Порт ожидания «медленного сервера»; по умолчанию настоящее. */
  readonly wait?: (ms: number) => Promise<void>;
  /** Что отдаёт и исполняет сервер; по умолчанию — раннер web на страницах. */
  readonly product?: WebProduct;
};

/** Приложение сервера: то, чем один раннер отличается от другого. */
export type WebProduct = {
  readonly app: AnyUiAppDef;
  /** Код приложения — для уведомителя. */
  readonly codes: (app: AnyUiAppDef) => AppCodeLoaders;
  /** Видимые из них — меню в шапке страницы; своё меню у клиента — пусто. */
  readonly links: readonly PageRouteDef[];
  /** Сборка клиента; одна на процесс для одной и той же функции. */
  readonly assets: () => Promise<WebAssets>;
  /** Раннер открыт без входа: гость, одна страница на всех, свои модули. Нет — вход обязателен. */
  readonly open?: {
    /** Диспетчер учебного приложения → диспетчер продукта (добавить свои модули). */
    dispatch(
      example: UcDispatch<ExampleUser>,
      context: OpenContext,
    ): UcDispatch<ExampleUser>;
  };
};

/** Из чего продукт собирает свои модули: шина и лог раннера, каталог данных. */
export type OpenContext = ServerContext & { readonly dataDir: string };

/** Запущенный сервер: порт, разрешённые источники и остановка. */
export type WebServerHandle = {
  readonly port: number;
  readonly origins: readonly string[];
  /** Закрывает сокеты и освобождает сессии, не дожидаясь задержанного вызова; повторно — без действия. */
  stop(): Promise<void>;
};

/** Статические ответы сервера: сборка клиента и стили, готовые к отдаче. */
export type WebAssets = {
  readonly code: string;
  readonly styles: string;
  /** Куски сборки кроме входного. */
  readonly chunks?: readonly WebChunk[];
};

export type WebChunk = {
  /** Имя файла: отдаётся по `/<имя>`. */
  readonly path: string;
  readonly code: string;
  /** Исходный файл, ради которого кусок выделен; у общего куска нет. */
  readonly entryPoint?: string;
  /** Отдаётся через раз — учебный отказ загрузки. */
  readonly flaky: boolean;
};
