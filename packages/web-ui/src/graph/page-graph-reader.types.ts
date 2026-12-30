/** Узел `pageRoute` с валидными свойствами; `app` — `id` приложения UI над ним. */
export type PageRouteNode = {
  readonly id: string;
  readonly app: string;
  readonly path: string;
  readonly entry: string;
};

/** Узел `screen`: имена модуля и экрана — из `id`, `params` — JSON Schema параметров. */
export type PageScreenNode = {
  readonly id: string;
  readonly module: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
};

/** Экран web-приложения или вклад в его месте: что читает и назвал ли `refresh`. */
export type PageReaderNode = {
  readonly id: string;
  readonly kind: 'screen' | 'plug';
  /** Есть запись `refresh` или отказ `never`. */
  readonly declared: boolean;
  /** `id` query UC загрузки. */
  readonly reads: readonly string[];
};
