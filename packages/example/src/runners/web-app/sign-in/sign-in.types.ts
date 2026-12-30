import type { PersonPasses } from './person-passes';

/** Настоящий вход приложения: поле `signIn` сервера страницы. */
export type SignIn = {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Человек приложения. Приложение вправе завести нового здесь же. */
  readonly person: (who: TelegramPerson) => Promise<SignInPerson>;
  readonly passes: PersonPasses;
  readonly words: SignInWords;
  /** Подставной Telegram; только петля. */
  readonly telegram?: string;
};

export type SignInPerson =
  | { readonly kind: 'known'; readonly uuid: string }
  | { readonly kind: 'unknown' } // не пускаем
  | { readonly kind: 'busy' }; // сервис людей молчит: позже узнаем

/** Почему не вошли: `why` страницы исхода и строки лога. */
export type SignInWhy =
  | 'denied'
  | 'silent'
  | 'late'
  | 'lost'
  | 'ours'
  | 'busy'
  | 'unknown';

/** Слова страницы исхода и кнопки входа; их правит продукт. */
export type SignInWords = {
  /** Перед уходом в Telegram. */
  readonly leaving: string;
  readonly again: string;
  readonly open: string;
  readonly outcomes: Readonly<
    Record<SignInWhy, { readonly heading: string; readonly text: string }>
  >;
};

/** Что остаётся от `id_token` после проверки; прочее забыто сразу. */
export type TelegramPerson = {
  readonly id: number;
  /** До 256 знаков. */
  readonly name?: string;
  /** Нет поля — Telegram не прислал; `null` — ника нет. */
  readonly username?: string | null;
};
