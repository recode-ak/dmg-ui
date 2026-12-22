/** Имена переменных окружения примера (D-UI-68): единственный список для `RunnerEnv`, README и `.env.example`. */
export const ENV_NAMES = {
  token: 'EXAMPLE_TG_TOKEN',
  users: 'EXAMPLE_TG_USERS',
  log: 'EXAMPLE_TG_LOG',
  trace: 'EXAMPLE_TG_TRACE',
  data: 'EXAMPLE_TG_DATA',
  dev: 'EXAMPLE_TG_DEV',
} as const;

/** Те же имена списком. */
export const ENV_VARIABLES: readonly string[] = Object.values(ENV_NAMES);
