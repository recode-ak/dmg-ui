import type { FieldFormat } from './field-description.types';

/** Части календарного времени: только числа, без текста локали. */
type DateParts = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;
const TEXT_DATE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const TEXT_DATE_TIME = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/;
const MINUTE_MS = 60_000;

/**
 * Дата поля входа (DEBT-UI-56, D-UI-135): значение схемы ⇄ текст человека
 * «ДД.ММ.ГГГГ ЧЧ:ММ». Экземпляр держит формат поля и зону места: `date` и
 * `datetime` наивные — зону не читают, `timestamp` хранится в UTC, поэтому
 * зона нужна и на показе, и на разборе. Без зоны `timestamp` не показывается
 * и не разбирается — значение остаётся как есть, его отвергнет схема поля.
 * Невалидный текст `parse` возвращает как есть: замечание даёт схема поля.
 */
export class FieldDate {
  private readonly format: FieldFormat;
  private readonly zone: string | undefined;

  private constructor(format: FieldFormat, zone: string | undefined) {
    this.format = format;
    this.zone = zone;
  }

  /** Дата поля в формате и зоне места; без зоны — только наивные форматы. */
  static of(format: FieldFormat, zone?: string): FieldDate {
    return new FieldDate(format, zone);
  }

  /** Текст человека по значению схемы; невалидное значение — как есть. */
  show(value: string): string {
    if (this.format === 'timestamp') {
      const instant = Date.parse(value);
      if (Number.isNaN(instant) || this.zone === undefined) return value;
      return FieldDate.calendar(
        FieldDate.zoned(new Date(instant), this.zone),
        true,
      );
    }
    const parts = FieldDate.isoParts(value, this.format);
    return parts === undefined
      ? value
      : FieldDate.calendar(parts, this.format === 'datetime');
  }

  /** Значение схемы по тексту человека; невалидный текст — как есть. */
  parse(text: string): string {
    if (this.format === 'date') {
      const parts = FieldDate.textDate(text);
      return parts === undefined ? text : FieldDate.isoDate(parts);
    }
    const parts = FieldDate.textDateTime(text);
    if (parts === undefined) return text;
    if (this.format === 'datetime') return FieldDate.isoDateTime(parts);
    if (this.zone === undefined) return text;
    return new Date(FieldDate.instant(parts, this.zone)).toISOString();
  }

  /**
   * Зона, в которой человек вводит `timestamp`: смещение места на момент `at` —
   * «UTC+5», «UTC+5:30», «UTC−3», «UTC». У наивных форматов и без зоны —
   * `undefined`: текст человека зону не несёт.
   */
  zoneText(at: number): string | undefined {
    if (this.format !== 'timestamp' || this.zone === undefined) {
      return undefined;
    }
    const minutes = Math.round(FieldDate.offset(this.zone, at) / MINUTE_MS);
    if (minutes === 0) return 'UTC';
    const sign = minutes > 0 ? '+' : '−';
    const hours = Math.floor(Math.abs(minutes) / 60);
    const rest = Math.abs(minutes) % 60;
    return `UTC${sign}${hours}${rest === 0 ? '' : `:${FieldDate.pad(rest)}`}`;
  }

  /** Части ISO-значения; строка не той формы или не дата — `undefined`. */
  private static isoParts(
    value: string,
    format: FieldFormat,
  ): DateParts | undefined {
    const match = (format === 'date' ? ISO_DATE : ISO_DATE_TIME).exec(value);
    if (match === null) return undefined;
    const parts: DateParts = {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: match[4] === undefined ? 0 : Number(match[4]),
      minute: match[5] === undefined ? 0 : Number(match[5]),
    };
    return FieldDate.exists(parts) ? parts : undefined;
  }

  /** Части текста «ДД.ММ.ГГГГ»; не дата — `undefined`. */
  private static textDate(text: string): DateParts | undefined {
    const match = TEXT_DATE.exec(text);
    if (match === null) return undefined;
    const parts: DateParts = {
      year: Number(match[3]),
      month: Number(match[2]),
      day: Number(match[1]),
      hour: 0,
      minute: 0,
    };
    return FieldDate.exists(parts) ? parts : undefined;
  }

  /** Части текста «ДД.ММ.ГГГГ ЧЧ:ММ»; не дата со временем — `undefined`. */
  private static textDateTime(text: string): DateParts | undefined {
    const match = TEXT_DATE_TIME.exec(text);
    if (match === null) return undefined;
    const parts: DateParts = {
      year: Number(match[3]),
      month: Number(match[2]),
      day: Number(match[1]),
      hour: Number(match[4]),
      minute: Number(match[5]),
    };
    return FieldDate.exists(parts) && parts.hour < 24 && parts.minute < 60
      ? parts
      : undefined;
  }

  /** Дата есть в календаре: месяц, число и високосный год сходятся. */
  private static exists(parts: DateParts): boolean {
    const { year, month, day } = parts;
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }

  /** Момент времени по местному времени зоны. */
  private static instant(parts: DateParts, zone: string): number {
    const wall = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    );
    // Смещение ищется дважды: у второго прохода — уже у найденного момента,
    // поэтому переход на летнее время не сдвигает результат на час.
    const first = wall - FieldDate.offset(zone, wall);
    return wall - FieldDate.offset(zone, first);
  }

  /** Смещение зоны в мс: местное время минус UTC в тот же момент. */
  private static offset(zone: string, instant: number): number {
    const local = FieldDate.zoned(new Date(instant), zone);
    const wall = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
    );
    return wall - Math.floor(instant / MINUTE_MS) * MINUTE_MS;
  }

  /** Местное время зоны в моменте `date`. */
  private static zoned(date: Date, zone: string): DateParts {
    const parts = new Map(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    );
    return {
      year: Number(parts.get('year')),
      month: Number(parts.get('month')),
      day: Number(parts.get('day')),
      hour: Number(parts.get('hour')),
      minute: Number(parts.get('minute')),
    };
  }

  /** «ДД.ММ.ГГГГ» и, если `time`, « ЧЧ:ММ». */
  private static calendar(parts: DateParts, time: boolean): string {
    const date = [parts.day, parts.month, parts.year]
      .map((part) => FieldDate.pad(part))
      .join('.');
    return time
      ? `${date} ${FieldDate.pad(parts.hour)}:${FieldDate.pad(parts.minute)}`
      : date;
  }

  private static isoDate(parts: DateParts): string {
    const [year, month, day] = [parts.year, parts.month, parts.day].map(
      (part) => FieldDate.pad(part),
    );
    return `${year}-${month}-${day}`;
  }

  private static isoDateTime(parts: DateParts): string {
    return `${FieldDate.isoDate(parts)}T${FieldDate.pad(parts.hour)}:${FieldDate.pad(parts.minute)}`;
  }

  private static pad(value: number): string {
    return String(value).padStart(2, '0');
  }
}
