import { describe, expect, test } from 'bun:test';
import { afterWords, sinceWords } from './until-words';

// Момент, до которого агент не отвечает, словами пояса человека.

/** Полночь 1 января 2027 в `Asia/Almaty`. */
const NEW_YEAR = Date.UTC(2026, 11, 31, 19);

describe('sinceWords: с какого момента снова можно', () => {
  test.each([
    ['Asia/Almaty', '1 января'],
    ['Europe/Moscow', '22:00 31 декабря'],
    ['Asia/Tokyo', '04:00 1 января'],
  ])('%s — «%s»', (timeZone, words) => {
    expect(sinceWords(NEW_YEAR, timeZone)).toBe(words);
  });

  test('секунды округляются вверх до минуты', () => {
    expect(sinceWords(NEW_YEAR + 30_000, 'Asia/Almaty')).toBe('00:01 1 января');
    expect(sinceWords(NEW_YEAR - 30_000, 'Asia/Almaty')).toBe('1 января');
  });

  test('смещение с получасом', () => {
    expect(sinceWords(NEW_YEAR, 'Asia/Kolkata')).toBe('00:30 1 января');
  });

  test('зимнее смещение', () => {
    expect(sinceWords(Date.UTC(2026, 11, 1, 5), 'America/New_York')).toBe(
      '1 декабря',
    );
  });
});

describe('afterWords: после какого времени', () => {
  const at = Date.UTC(2026, 11, 24, 14, 5);

  test('часы и минуты пояса', () => {
    expect(afterWords(at, 'Asia/Oral')).toBe('19:05');
    expect(afterWords(at, 'Europe/Moscow')).toBe('17:05');
  });

  test('полминуты — вверх, доля секунды — тоже', () => {
    expect(afterWords(at + 30_000, 'Asia/Oral')).toBe('19:06');
    expect(afterWords(at + 1, 'Asia/Oral')).toBe('19:06');
  });

  test('23:59:30 — это 00:00', () => {
    expect(afterWords(NEW_YEAR - 30_000, 'Asia/Almaty')).toBe('00:00');
  });
});
