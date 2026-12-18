import type { AnyUiAppDef } from 'dmg-ui';

/** Сверка покрытия: приложение UI бота и каталог прогона с файлами миров. */
export type NotificationCoverageSpec = {
  readonly app: AnyUiAppDef;
  readonly dir: string;
};

/** Итог сверки: уведомления приложения без доставки и текст для человека. */
export type NotificationCoverage = {
  /** id узлов уведомлений приложения, которых не доставил ни один мир, — порядок Def. */
  readonly missing: readonly string[];
  readonly text: string;
};
