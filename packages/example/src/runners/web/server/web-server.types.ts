import type { AnyUiAppDef, AppCodeLoaders } from 'dmg-ui';
import type { PageFramesSpec, PageLogger, PageRouteDef } from 'dmg-ui/web-ui';
import type { PageFile } from '../../web-app/server/page-files';
import type { ThemeScript } from '../../web-app/server/theme-script';
import type { SignIn } from '../../web-app/sign-in/sign-in.types';
import type { PageShellMarkup } from './page-shell.types';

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
  /** Пределы кадров сокета, в `guest` — гостя (`PageSockets`); нет — умолчания. */
  readonly frames?: PageFramesSpec;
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
  /** Раннер открыт без входа: гость и одна страница на всех. Нет — вход обязателен. */
  readonly open?: boolean;
  /**
   * Настоящий вход через Telegram, только вместе с `open`: `/_enter`,
   * `/_enter/back`, `/_enter/out`; пропуск вошедшего ищется раньше прочих. Нет
   * — сервер прежний.
   */
  readonly signIn?: SignIn;
  /** Своя разметка страницы; нет — страница раннера без добавок. */
  readonly page?: PageShellMarkup;
};

/** Запущенный сервер: порт, разрешённые источники и остановка. */
export type WebServerHandle = {
  readonly port: number;
  readonly origins: readonly string[];
  /** Закрывает сокеты и освобождает сессии, не дожидаясь задержанного вызова; повторно — без действия. */
  stop(): Promise<void>;
  /** Закрыть соединения, пропуск которых больше не узнаётся. */
  recheck(): Promise<void>;
};

/** Статические ответы сервера: сборка клиента и стили, готовые к отдаче. */
export type WebAssets = {
  readonly code: string;
  readonly styles: string;
  /**
   * Пути входного куска и листа стилей, когда имена несут хеш содержимого:
   * такие браузер держит год. Нет — `/_app.js` и `/_app.css` без срока.
   */
  readonly entry?: string;
  readonly sheet?: string;
  /** Куски сборки кроме входного. */
  readonly chunks?: readonly WebChunk[];
  /** Шрифты `woff2`, на которые ссылаются стили. */
  readonly fonts?: readonly WebFont[];
  /** Название открытой страницы во вкладке; нет — раннера web. */
  readonly title?: string;
  /** Ссылки установки на телефон в `<head>` и файлы под них. */
  readonly head?: string;
  readonly files?: ReadonlyMap<string, PageFile>;
  /** Скрипт темы для `<head>`; нет — тема только системная. */
  readonly theme?: ThemeScript;
};

export type WebFont = {
  /** Путь отдачи целиком. */
  readonly path: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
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
