import type { Timestamp } from 'dmg-core';
import type { ZoneFields } from './dev-clock.types';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Местное время зоны IANA через `Intl` (D-UI-213): момент → дата и время
 * зоны и обратно. Несуществующее местное время (`31.02`, `25:00`, пропуск при
 * переходе часов) — `undefined`. Зона не IANA — исключение `Intl` (`RangeError`).
 */
export class ZoneTime {
  /** Предел момента `Date`, мс: дальше `Intl` и `toISOString` бросают. */
  static readonly LIMIT = 8.64e15;
  /**
   * Потолок часов dev-режима — на 100 лет ниже предела: сдвиг вплотную к
   * пределу, а системные часы идут дальше — и часы вышли бы из `Date`.
   */
  static readonly CEILING = ZoneTime.LIMIT - 100 * 365 * DAY;
  private readonly format: Intl.DateTimeFormat;

  constructor(readonly zone: string) {
    this.format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  }

  /** Местные дата и время момента. */
  fields(at: Timestamp): ZoneFields {
    const { year, month, day, hour, minute } = this.parts(at);
    return { year, month, day, hour, minute };
  }

  /** Момент не позже потолка: часы dev-режима идут только вперёд. */
  static within(at: Timestamp): boolean {
    return at <= ZoneTime.CEILING;
  }

  /**
   * Момент местных даты и времени; несуществующие и в последние сутки до
   * потолка — `undefined`.
   */
  at(fields: ZoneFields): Timestamp | undefined {
    const wall = Date.UTC(
      fields.year,
      fields.month - 1,
      fields.day,
      fields.hour,
      fields.minute,
    );
    // Смещение зоны меньше суток: дальше суток от потолка момент в нём.
    if (!ZoneTime.within(wall + DAY)) return undefined;
    // Смещение зоны у момента зависит от самого момента: второй шаг — у найденного.
    const guess = wall - this.offset(wall);
    const at = wall - this.offset(guess);
    const back = this.fields(at);
    const same = (Object.keys(fields) as (keyof ZoneFields)[]).every(
      (name) => back[name] === fields[name],
    );
    return same ? at : undefined;
  }

  /** `дд.мм.гггг чч:мм` по зоне. */
  text(at: Timestamp): string {
    const { year, month, day, hour, minute } = this.fields(at);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${two(day)}.${two(month)}.${year} ${two(hour)}:${two(minute)}`;
  }

  /** Смещение зоны у момента, мс: местное «на стене» минус UTC. */
  private offset(at: Timestamp): number {
    const p = this.parts(at);
    const wall = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    return wall - Math.floor(at / 1000) * 1000;
  }

  private parts(at: Timestamp): ZoneFields & { readonly second: number } {
    const found: Record<string, number> = {};
    for (const part of this.format.formatToParts(at)) {
      if (part.type !== 'literal') found[part.type] = Number(part.value);
    }
    return {
      year: found.year ?? 0,
      month: found.month ?? 0,
      day: found.day ?? 0,
      hour: found.hour ?? 0,
      minute: found.minute ?? 0,
      second: found.second ?? 0,
    };
  }
}
