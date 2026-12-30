import type { ModulePassport } from 'dmg-ui/web-ui';

/** Пробы сбоев — не разделы приложения: в меню им не место. */
const TRIAL: readonly string[] = ['/faulty', '/faulty-later', '/missing'];

/**
 * Меню одно всем, и гостю: закрытое отвечает «Войди, чтобы открыть». Решает
 * сервер, а не меню. `trial` — учебные сбои под страницей.
 */
export const menuOf = (
  passports: readonly ModulePassport[],
): {
  readonly main: ModulePassport['menu'];
  readonly trial: ModulePassport['menu'];
} => {
  const items = passports.flatMap((passport) => passport.menu);
  return {
    main: items.filter((item) => !TRIAL.includes(item.href)),
    trial: items.filter((item) => TRIAL.includes(item.href)),
  };
};
