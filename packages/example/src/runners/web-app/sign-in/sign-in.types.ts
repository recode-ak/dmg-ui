import type { PersonPasses } from './person-passes';

/** Настоящий вход приложения: поле `signIn` сервера страницы. */
export type SignIn = {
  readonly passes: PersonPasses;
};
