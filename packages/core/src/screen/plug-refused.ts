import type { DomainError } from 'dmg-core';

/**
 * Отказ чтения, которым вклад ответил вместо показа (D-UI-247): им кончается
 * `plugs.show`. Хозяин не поймал — отвечает этим отказом сам; поймал —
 * показывает остальное. Текст — из имён и кода: он идёт в лог.
 */
export class PlugRefused extends Error {
  override readonly name = 'PlugRefused';

  constructor(
    plug: string,
    readonly error: DomainError,
  ) {
    super(`Вклад ${plug}: отказ чтения ${error.code}`);
  }
}
