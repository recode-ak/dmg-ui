import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { FieldDate } from './field-date';

// Дата поля входа (D-UI-135, DEBT-UI-56): ISO-строка схемы ⇄ текст человека
// «ДД.ММ.ГГГГ ЧЧ:ММ». Зона нужна только `timestamp` — хранение в UTC; `date` и
// `datetime` наивные, зону не читают.

const ORAL = 'Asia/Oral';
const BERLIN = 'Europe/Berlin';

const isoTimestamp = v.pipe(v.string(), v.isoTimestamp());

/** Момент, который записывает `parse` для `timestamp`, в мс; не ISO — `NaN`. */
const instantOf = (text: string, zone: string): number => {
  const parsed = FieldDate.of('timestamp', zone).parse(text);
  return v.safeParse(isoTimestamp, parsed).success
    ? Date.parse(parsed)
    : Number.NaN;
};

describe('FieldDate.show — наивные date и datetime', () => {
  test.each([
    ['date', '2026-12-31', '31.12.2026'],
    ['datetime', '2026-12-31T23:30', '31.12.2026 23:30'],
  ] as const)('%s не зависит от зоны', (format, value, text) => {
    for (const zone of [ORAL, BERLIN, 'Pacific/Kiritimati']) {
      expect(FieldDate.of(format, zone).show(value)).toBe(text);
    }
  });
});

describe('FieldDate.show — timestamp в зоне', () => {
  test.each([
    ['2026-03-29T10:30:00.000Z', ORAL, '29.03.2026 15:30'],
    ['2026-03-29T10:30:00.000Z', BERLIN, '29.03.2026 12:30'],
    ['2026-12-31T22:30:00.000Z', ORAL, '01.01.2027 03:30'],
  ])('%s в зоне %s — %s', (value, zone, text) => {
    expect(FieldDate.of('timestamp', zone).show(value)).toBe(text);
  });

  test.each([
    ['перед переходом на летнее время', '2026-03-29T00:59:00.000Z', '01:59'],
    [
      'сразу после перехода на летнее время',
      '2026-03-29T01:00:00.000Z',
      '03:00',
    ],
    ['перед возвратом на зимнее время', '2026-10-25T00:59:00.000Z', '02:59'],
    [
      'сразу после возврата на зимнее время',
      '2026-10-25T01:00:00.000Z',
      '02:00',
    ],
  ])('Берлин, %s', (_, value, time) => {
    const date = value.slice(0, 10).split('-').reverse().join('.');

    expect(FieldDate.of('timestamp', BERLIN).show(value)).toBe(
      `${date} ${time}`,
    );
  });
});

describe('FieldDate.parse — текст человека в ISO', () => {
  test('date — ISO-дата', () => {
    expect(FieldDate.of('date', ORAL).parse('31.12.2026')).toBe('2026-12-31');
  });

  test('datetime — ISO без секунд и зоны', () => {
    expect(FieldDate.of('datetime', ORAL).parse('31.12.2026 09:05')).toBe(
      '2026-12-31T09:05',
    );
  });

  test('29 февраля — только в високосный год', () => {
    expect(FieldDate.of('date', ORAL).parse('29.02.2028')).toBe('2028-02-29');
    expect(FieldDate.of('date', ORAL).parse('29.02.2027')).toBe('29.02.2027');
  });

  test('timestamp: запись проходит isoTimestamp и называет момент зоны', () => {
    const at = Date.parse('2026-03-29T10:30:00.000Z');

    expect(instantOf('29.03.2026 15:30', ORAL)).toBe(at);
    expect(instantOf('29.03.2026 12:30', BERLIN)).toBe(at);
  });

  test.each([
    ['зима, накануне перехода', '28.03.2026 12:00', '2026-03-28T11:00:00.000Z'],
    ['лето, день перехода', '29.03.2026 12:00', '2026-03-29T10:00:00.000Z'],
    ['первая минута лета', '29.03.2026 03:00', '2026-03-29T01:00:00.000Z'],
    ['зима после возврата', '25.10.2026 12:00', '2026-10-25T11:00:00.000Z'],
  ])('timestamp в Берлине, %s', (_, text, utc) => {
    expect(instantOf(text, BERLIN)).toBe(Date.parse(utc));
  });

  test('круг show → parse возвращает тот же момент', () => {
    const value = '2026-10-25T01:30:00.000Z';

    const text = FieldDate.of('timestamp', BERLIN).show(value);

    expect(instantOf(text, BERLIN)).toBe(Date.parse(value));
  });
});

describe('FieldDate — без зоны', () => {
  test('timestamp не показывается и не разбирается: значение остаётся как есть', () => {
    const value = '2026-03-29T10:30:00.000Z';
    const date = FieldDate.of('timestamp');

    expect(date.show(value)).toBe(value);
    expect(date.parse('29.03.2026 15:30')).toBe('29.03.2026 15:30');
  });

  test('date зоны не требует', () => {
    const date = FieldDate.of('date');

    expect(date.show('2026-12-31')).toBe('31.12.2026');
    expect(date.parse('31.12.2026')).toBe('2026-12-31');
  });
});

describe('FieldDate.parse — невалидный текст остаётся строкой', () => {
  test.each([
    ['', 'date'],
    ['abc', 'date'],
    ['31.02.2026', 'date'],
    ['31.12.26', 'date'],
    ['31.12.2026', 'datetime'],
    ['31.12.2026 25:00', 'datetime'],
    ['31.12.2026', 'timestamp'],
  ] as const)('«%s» как %s — без изменений', (text, format) => {
    expect(FieldDate.of(format, ORAL).parse(text)).toBe(text);
  });
});

describe('FieldDate.zoneText — зона ввода timestamp', () => {
  const at = Date.UTC(2026, 11, 4, 12, 0);

  test('timestamp с зоной — смещение «UTC+5» на момент `at`', () => {
    expect(FieldDate.of('timestamp', ORAL).zoneText(at)).toBe('UTC+5');
  });

  test('дробное и отрицательное смещение — «UTC+5:30», «UTC−3», нулевое — «UTC»', () => {
    expect(FieldDate.of('timestamp', 'Asia/Kolkata').zoneText(at)).toBe(
      'UTC+5:30',
    );
    expect(FieldDate.of('timestamp', 'America/Sao_Paulo').zoneText(at)).toBe(
      'UTC−3',
    );
    expect(FieldDate.of('timestamp', 'UTC').zoneText(at)).toBe('UTC');
  });

  test('наивные форматы и timestamp без зоны — зоны нет', () => {
    expect(FieldDate.of('date', ORAL).zoneText(at)).toBeUndefined();
    expect(FieldDate.of('datetime', ORAL).zoneText(at)).toBeUndefined();
    expect(FieldDate.of('timestamp').zoneText(at)).toBeUndefined();
  });
});
