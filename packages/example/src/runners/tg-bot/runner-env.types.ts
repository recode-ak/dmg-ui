/** Уровень журнала примера. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Разобранное окружение примера (D-UI-68). */
export type RunnerEnvValue = {
  token: string;
  /** Допущенные id Telegram: один или два, первый — A, второй — B. */
  users: number[];
  logLevel: LogLevel;
  tracePath?: string;
  dataDir?: string;
};

/** Отказ разбора: имя переменной и текст без её значения. */
export type RunnerEnvError = {
  variable: string;
  text: string;
};
