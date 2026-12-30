export type WebAppStartSpec<T, C> = {
  connect(): Promise<T>;
  /** Загрузить реестр кода приложения — все экраны, уведомления и вклады. */
  load(): Promise<C>;
  /** Есть и соединение, и код: каркас и первая загрузка. */
  ready(end: T, codes: C): Promise<void>;
  /** Соединения или кода не будет: показать отказ. */
  failed(): void;
};

/**
 * Запуск страницы: реестр кода грузится заранее, рядом с соединением, — после
 * старта открытие раздела не зависит от загрузки кода экрана.
 * @see ./web-app-start.test.ts
 */
export const startWebApp = async <T, C>(
  spec: WebAppStartSpec<T, C>,
): Promise<void> => {
  let end: T;
  let codes: C;
  try {
    [end, codes] = await Promise.all([spec.connect(), spec.load()]);
  } catch {
    spec.failed();
    return;
  }
  await spec.ready(end, codes);
};
