import type { Timestamp } from 'dmg-core';
import type { Clock } from 'dmg-core/app';
import { ClockShift } from '../testing/case/clock-shift';
import { DEV_CLOCK_TEXTS } from './dev-clock.const';
import type { DevClockSpec } from './dev-clock.types';
import { ZoneTime } from './zone-time';

const MINUTE = 60 * 1000;
const TIME = /^(\d{2}):(\d{2})$/;
const DATE = /^(\d{2})\.(\d{2})(?:\.(\d{4}))?$/;

/** Куда переводить: момент или ответ-отказ. */
type Target = { readonly at: Timestamp } | { readonly reply: string };

/** Доступ к закрытому ответу часов — из статического блока `DevClock`. */
let answerOf: (clock: DevClock, text: string) => Promise<string | undefined>;

/**
 * Ответ на `/clock …` (D-UI-213); текст не эта команда — `undefined`. Зовёт
 * только допуск `DevPersonas`: вне входа пакета, у часов метода нет.
 */
export const devClockCommand = (
  clock: DevClock,
  text: string,
): Promise<string | undefined> => answerOf(clock, text);

/**
 * Часы dev-режима (D-UI-213): порт `Clock` ядра — системные часы со сдвигом;
 * `/clock` двигает их только вперёд и зовёт колбэк сдвига продукта. Сдвиг
 * живёт в памяти процесса: хранить его между запусками — дело продукта,
 * сохранённое возвращается полем `shift` объявления.
 *
 * @see dev-clock.test.ts
 */
export class DevClock {
  readonly clock: Clock;
  private offset: number;
  private readonly zone: ZoneTime;

  static {
    answerOf = (clock, text) => clock.answer(text);
  }

  constructor(private readonly spec: DevClockSpec) {
    try {
      this.zone = new ZoneTime(spec.zone);
    } catch {
      throw new Error(`DevClock: зона «${spec.zone}» — не зона IANA`);
    }
    const now = spec.now ?? Date.now;
    // Без начального сдвига сборка часов не читает: `now` продукта может
    // замыкать то, что объявлено ниже.
    this.offset =
      spec.shift === undefined ? 0 : DevClock.initial(spec.shift, now());
    this.clock = () => now() + this.offset;
  }

  /** Ответ на `/clock …` — только через `devClockCommand`. */
  private async answer(text: string): Promise<string | undefined> {
    const [command, ...args] = text.trim().split(/\s+/);
    if (command !== DEV_CLOCK_TEXTS.command) return undefined;
    if (args.length === 0) {
      return [this.status(), DEV_CLOCK_TEXTS.forms].join('\n');
    }
    // Один момент на разбор и сдвиг: системные часы идут, и по второму чтению
    // сдвиг мог бы уменьшиться — перезапуск отказал бы сохранённой сумме.
    const before = this.clock();
    const target = this.target(args, before);
    if ('reply' in target) return target.reply;
    // Любая форма: момент вне `Date` сломал бы часы до перезапуска.
    if (!ZoneTime.within(target.at)) return this.invalid(args);
    const by = target.at - before;
    this.offset += by;
    this.spec.logger.info('DevClock', 'сдвиг часов', {
      byMs: by,
      offsetMs: this.offset,
    });
    return (await this.shifted(before))
      ? this.status()
      : [this.status(), DEV_CLOCK_TEXTS.failed].join('\n');
  }

  /**
   * Колбэк сдвига продукта; сбой — `error` с именем ошибки (текст может нести
   * данные людей) и `false`: сдвиг уже сделан, назад его не вернуть.
   */
  private async shifted(before: Timestamp): Promise<boolean> {
    try {
      await this.spec.onShift(before, this.offset);
      return true;
    } catch (error) {
      this.spec.logger.error('DevClock', 'колбэк сдвига не удался', {
        error: error instanceof Error ? error.name : typeof error,
      });
      return false;
    }
  }

  /**
   * Момент по аргументам: `+N<m|h|d>`; `чч:мм` — ближайшие по зоне (сегодня,
   * не позже текущего — завтра по календарю зоны); `дд.мм[.гггг] чч:мм` —
   * момент зоны, не позже текущего — отказ «назад нельзя». Мимо формы — отказ
   * с формами; у отказа — состояние. Предел `Date` проверяет `answer`.
   */
  private target(args: readonly string[], now: Timestamp): Target {
    const arg = args.join(' ');
    const invalid = { reply: this.invalid(args) };
    const ms = args.length === 1 ? ClockShift.ms(arg) : undefined;
    if (ms !== undefined) return { at: now + ms };
    const [first = '', second = ''] = args;
    const today = this.zone.fields(now);
    if (args.length === 1) {
      const time = TIME.exec(first);
      if (time === null) return invalid;
      const at = this.zone.at({ ...today, ...DevClock.time(time) });
      if (at === undefined) return invalid;
      if (at > now) return { at };
      // Завтра — по календарю зоны: в сутках бывает 23 и 25 часов.
      const next = new Date(
        Date.UTC(today.year, today.month - 1, today.day + 1),
      );
      const tomorrow = this.zone.at({
        year: next.getUTCFullYear(),
        month: next.getUTCMonth() + 1,
        day: next.getUTCDate(),
        ...DevClock.time(time),
      });
      return tomorrow === undefined ? invalid : { at: tomorrow };
    }
    const date = DATE.exec(first);
    const time = TIME.exec(second);
    if (args.length !== 2 || date === null || time === null) return invalid;
    const at = this.zone.at({
      year: date[3] === undefined ? today.year : Number(date[3]),
      month: Number(date[2]),
      day: Number(date[1]),
      ...DevClock.time(time),
    });
    if (at === undefined) return invalid;
    if (at <= now) {
      return { reply: [DEV_CLOCK_TEXTS.past(arg), this.status()].join('\n') };
    }
    return { at };
  }

  /** Отказ «мимо формы»: формы и состояние. */
  private invalid(args: readonly string[]): string {
    return [
      DEV_CLOCK_TEXTS.invalid(args.join(' ')),
      DEV_CLOCK_TEXTS.forms,
      this.status(),
    ].join('\n');
  }

  /**
   * Начальный сдвиг объявления. Отказ, а не ноль: данные уже записаны по
   * сдвинутым часам, и молчаливый ноль увёл бы время назад.
   */
  private static initial(shift: number, now: Timestamp): number {
    const refused = `DevClock: начальный сдвиг «${shift}»`;
    if (!Number.isInteger(shift) || shift < 0) {
      throw new Error(`${refused} — не целое число мс от 0`);
    }
    if (!ZoneTime.within(now + shift)) {
      throw new Error(`${refused} — часы дальше потолка`);
    }
    return shift;
  }

  private static time(match: RegExpExecArray) {
    return { hour: Number(match[1]), minute: Number(match[2]) };
  }

  /** Сдвиг крупными единицами и текущее время зоны. */
  private status(): string {
    const minutes = Math.round(this.offset / MINUTE);
    const parts = [
      [Math.floor(minutes / 1440), 'д'],
      [Math.floor((minutes % 1440) / 60), 'ч'],
      [minutes % 60, 'мин'],
    ] as const;
    const text = parts
      .filter(([n]) => n > 0)
      .map(([n, unit]) => `${n} ${unit}`)
      .join(' ');
    return DEV_CLOCK_TEXTS.status(
      text === '' ? DEV_CLOCK_TEXTS.noShift : DEV_CLOCK_TEXTS.shift(text),
      this.zone.text(this.clock()),
      this.spec.zone,
    );
  }
}
