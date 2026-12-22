import type { Logger } from 'dmg-core/app';
import type { SendMessageParams } from 'dmg-ui/tg-bot';
import type { TelegramPersonData } from '../testing/world/telegram-world.types';
import type { DevClock } from './dev-clock';

/** Персона dev-режима: человек мира и роль — только для списка `/persona`. */
export type DevPersona = TelegramPersonData & {
  /** В одну строку, скобки парные; панель имя читает без неё. */
  readonly role?: string;
};

/**
 * Dev-режим живого бота (D-UI-213): dev-аккаунт, персоны — люди мира тестов,
 * лог следа и часы, чья команда `/clock` принимается тем же допуском.
 */
export type DevPersonasSpec = {
  /** id Telegram dev-аккаунта — он же id его личного чата с ботом. */
  readonly dev: number;
  readonly persons: Readonly<Record<string, DevPersona>>;
  readonly logger: Logger;
  /** Часы с командой `/clock`: её принимает тот же допуск, что `/persona`. */
  readonly clock?: DevClock;
};

/**
 * Итог приёма (D-UI-213): ответ команды в dev-чат, апдейт узлу бота или
 * отказ — апдейт узлу не идёт.
 */
export type DevInbound =
  | { readonly kind: 'reply'; readonly reply: SendMessageParams }
  | { readonly kind: 'update'; readonly update: unknown }
  | { readonly kind: 'ignored' };

/** Человек сырого апдейта Telegram — часть, которую подменяет dev-режим. */
export type DevUpdateUser = {
  id?: unknown;
  is_bot?: unknown;
  first_name?: unknown;
};

/** Чат сырого апдейта Telegram. */
export type DevUpdateChat = { id?: unknown; type?: unknown };

/** Части сырого апдейта, которые читает и подменяет dev-режим. */
export type DevUpdate = {
  message?: { from?: DevUpdateUser; chat?: DevUpdateChat; text?: unknown };
  callback_query?: {
    from?: DevUpdateUser;
    message?: { message_id?: unknown; chat?: DevUpdateChat };
  };
};
