// Вход dmg-ui/tg-bot/dev: dev-режим живого бота (D-UI-213) — подмена личности
// персонами мира тестов с перенаправлением исходящих в dev-чат и часы со
// сдвигом командой `/clock`. Вне прод-входа dmg-ui/tg-bot: подключается
// только тестовым ботом продукта.

export { DevClock } from './dev-clock';
export type { DevClockSpec } from './dev-clock.types';
export { DevPersonas } from './dev-personas';
export type {
  DevInbound,
  DevPersona,
  DevPersonasSpec,
} from './dev-personas.types';
