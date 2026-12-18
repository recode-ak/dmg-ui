import type { TelegramPersonData } from './telegram-world.types';

/**
 * Проверка людей мира и персон dev-режима (D-UI-209, D-UI-213): `telegram` —
 * целое больше 0 и у каждого свой, `name` не пуст, в одну строку и у каждого
 * свой (пометка адресата `→ <имя>` — первая строка, по ней панель узнаёт
 * персону). Отказ — исключение с именем проверяющего (`owner`) первым словом.
 */
export const checkTelegramPersons = (
  owner: string,
  persons: Readonly<Record<string, TelegramPersonData>>,
): void => {
  const owners = new Map<number, string>();
  const names = new Map<string, string>();
  for (const [key, { telegram, name }] of Object.entries(persons)) {
    if (!Number.isSafeInteger(telegram) || telegram <= 0) {
      throw new Error(`${owner}: у «${key}» telegram — целое больше 0`);
    }
    if (typeof name !== 'string' || name.trim() === '') {
      throw new Error(`${owner}: у «${key}» пустое name`);
    }
    if (name.includes('\n')) {
      throw new Error(`${owner}: у «${key}» в name перевод строки`);
    }
    const taken = owners.get(telegram);
    if (taken !== undefined) {
      throw new Error(`${owner}: «${taken}» и «${key}» — один telegram`);
    }
    owners.set(telegram, key);
    const named = names.get(name);
    if (named !== undefined) {
      throw new Error(`${owner}: «${named}» и «${key}» — одно name «${name}»`);
    }
    names.set(name, key);
  }
};
