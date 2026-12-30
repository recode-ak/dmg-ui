import type { PersonPasses } from './person-passes';

/** Настоящий вход приложения: поле `signIn` сервера страницы. */
export type SignIn = {
  readonly passes: PersonPasses;
};

/** Что остаётся от `id_token` после проверки; прочее забыто сразу. */
export type TelegramPerson = {
  readonly id: number;
  /** До 256 знаков. */
  readonly name?: string;
  /** Нет поля — Telegram не прислал; `null` — ника нет. */
  readonly username?: string | null;
};
