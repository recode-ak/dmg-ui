/** Уровень журнала примера. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Разобранное окружение примера (D-UI-68). */
export type RunnerEnvValue = {
  token: string;
  /** Допущенные id Telegram: один или два, первый — A, второй — B; в dev-режиме — пусто. */
  users: number[];
  logLevel: LogLevel;
  tracePath?: string;
  dataDir?: string;
  /** id dev-аккаунта (D-UI-213): люди бота — персоны мира, часы — со сдвигом. */
  dev?: number;
};

/** Отказ разбора: имя переменной и текст без её значения. */
export type RunnerEnvError = {
  variable: string;
  text: string;
};
