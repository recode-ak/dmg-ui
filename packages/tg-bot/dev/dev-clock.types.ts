import type { Timestamp } from 'dmg-core';
import type { Clock, Logger } from 'dmg-core/app';

/** Объявление часов dev-режима (D-UI-213). */
export type DevClockSpec = {
  /** Зона IANA продукта: в ней задаются и показываются дата и время. */
  readonly zone: string;
  /**
   * Колбэк сдвига продукта: `before` — момент до сдвига (тот же, что у мира
   * тестов), `shift` — весь сдвиг после команды, мс: его и хранят.
   */
  readonly onShift: (before: Timestamp, shift: number) => void | Promise<void>;
  /** Начальный сдвиг, мс, — сохранённый продуктом `shift`; нет — 0. */
  readonly shift?: number;
  readonly logger: Logger;
  /** Системные часы без сдвига; нет — `Date.now`. */
  readonly now?: Clock;
};

/** Местные дата и время зоны: месяц — с 1. */
export type ZoneFields = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
};
