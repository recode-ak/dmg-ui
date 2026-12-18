import type { Timestamp } from 'dmg-core';
import type { Clock, Logger } from 'dmg-core/app';

/** Часы dev-режима (D-UI-213): зона продукта, колбэк сдвига, лог и системные часы. */
export type DevClockSpec = {
  /** Зона IANA продукта: в ней задаются и показываются дата и время. */
  readonly zone: string;
  /** Колбэк сдвига продукта — `before` — момент до сдвига (тот же, что у мира тестов). */
  readonly onShift: (before: Timestamp) => void | Promise<void>;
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
