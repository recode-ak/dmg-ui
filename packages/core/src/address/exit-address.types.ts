import type * as v from 'valibot';

/**
 * Пути параметров адреса в данных выхода: ключ — поле `params` экрана цели,
 * значение — путь через точку в `data` выхода (как `DataPath`).
 * Необязательный параметр — необязательный ключ.
 */
export type ExitParamsFrom<P extends v.GenericSchema> = {
  readonly [K in keyof v.InferInput<P>]: string;
};
