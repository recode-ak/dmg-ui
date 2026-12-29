import type { AnyUiAppDef, AppCodeLoaders } from 'dmg-ui';

export type WebAppStartSpec<T> = {
  connect(): Promise<T>;
  /** Загрузить код всех экранов, уведомлений и вкладов. */
  load(): Promise<void>;
  /** Есть и соединение, и код: каркас и первая загрузка. */
  ready(end: T): Promise<void>;
  /** Соединения или кода не будет: показать отказ. */
  failed(): void;
};

/**
 * Запуск страницы: коды грузятся заранее, рядом с соединением, — после старта
 * открытие раздела не зависит от загрузки кода экрана.
 * @see ./web-app-start.test.ts
 */
export const startWebApp = async <T>(
  spec: WebAppStartSpec<T>,
): Promise<void> => {
  let end: T;
  try {
    [end] = await Promise.all([spec.connect(), spec.load()]);
  } catch {
    spec.failed();
    return;
  }
  await spec.ready(end);
};

/** Всё, что есть в реестрах приложения; вклады экранов берёт его юнит. */
export const loadAppCodes = async (
  app: AnyUiAppDef,
  codes: Pick<
    AppCodeLoaders,
    'set' | 'has' | 'screen' | 'notification' | 'plug'
  >,
): Promise<void> => {
  const screens = codes.set.modules
    .flatMap((module) => module.screens)
    .filter((def) => codes.has(def));
  await Promise.all([
    ...screens.map((def) => codes.screen(def)),
    ...app.notifications.map((def) => codes.notification(def)),
    ...app.notifications
      .flatMap((def) => codes.set.plugsOf(def))
      .map((def) => codes.plug(def)),
  ]);
};
