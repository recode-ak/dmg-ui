import type { DomainError } from 'dmg-core';

/**
 * Отказ чтения, которым вклад ответил вместо показа (D-UI-247): им кончается
 * `plugs.show`. Бросает его только порт — сам вклад возвращает `err`. Хозяин
 * не поймал — отвечает этим отказом сам; поймал — показывает остальное.
 * `message` — из имени вклада и кода, его можно в лог; в `error` есть
 * payload, поэтому ловящий хозяин не пишет в лог объект целиком.
 */
export class PlugRefused extends Error {
  override readonly name = 'PlugRefused';

  /** `plug` — имя вклада (у стаба — ключ): его несут записи об отказе. */
  constructor(
    readonly plug: string,
    readonly error: DomainError,
  ) {
    super(`Вклад ${plug}: отказ чтения ${error.code}`);
  }
}
