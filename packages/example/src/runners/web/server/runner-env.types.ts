/** Уровень журнала примера. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Разобранное окружение примера. Каталог данных не задан — выбирает `main.ts`. */
export type RunnerEnvValue = {
  port: number;
  delayMs: number;
  logLevel: LogLevel;
  dataDir?: string;
};

/** Отказ разбора: имя переменной и текст без её значения. */
export type RunnerEnvError = {
  variable: string;
  text: string;
};
