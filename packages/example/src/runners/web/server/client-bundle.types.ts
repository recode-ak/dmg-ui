/**
 * Что собирать: вход (абсолютный путь) и виртуальные файлы поверх диска; по
 * умолчанию — клиент примера. `split` — сборка кусками (`import()` — отдельный
 * файл) с плагинами видов и со сжатием кода.
 */
export type ClientBundleSpec = {
  readonly entry: string;
  readonly files?: Record<string, string>;
  readonly split?: { readonly plugins?: Bun.BunPlugin[] };
};

/** Кусок сборки кусками; первый — входной `_app-<хеш>.js`, по нему его путь. */
export type ClientChunk = {
  /** Имя файла без каталога. */
  readonly path: string;
  readonly code: string;
  /** Вход, ради которого кусок выделен; у общего куска нет. */
  readonly entryPoint?: string;
  /** Входы, код которых лежит в куске. */
  readonly inputs: readonly string[];
};

/** Результат сборки: вывод и то, что видно в метафайле. */
export type ClientBundleResult = {
  /** Текст единственного выхода, у сборки кусками — входного куска. */
  readonly code: string;
  /** Пути входов сборки (от корня запуска, с `../` до корня репо). */
  readonly inputs: string[];
  /** Пути всех импортов входов, в том числе внешних (`node:*` под браузер заменяется пустым объектом, но здесь виден). */
  readonly imports: string[];
  /** Число выходов: клиент раннера web собирается одним файлом. */
  readonly outputs: number;
  /** Куски — только у сборки кусками. */
  readonly chunks?: readonly ClientChunk[];
};
