import type { Timestamp } from 'dmg-core';

/** Язык фраз экрана: слова встают в русский текст при любой локали человека. */
const LANGUAGE = 'ru-RU';
const MINUTE = 60_000;

/** Вверх: в 19:05:30 ещё нельзя, значит «19:06». */
const wholeMinute = (until: Timestamp) => Math.ceil(until / MINUTE) * MINUTE;

/** Часы и минуты у человека: `19:05`. */
export const afterWords = (until: Timestamp, timeZone: string): string =>
  new Intl.DateTimeFormat(LANGUAGE, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(wholeMinute(until));

/**
 * Когда у человека снова можно, вместе с предлогом: `с 1 января`, не в
 * полночь — `31 декабря после 22:00 по твоему времени`.
 */
export const whenWords = (until: Timestamp, timeZone: string): string => {
  const day = new Intl.DateTimeFormat(LANGUAGE, {
    timeZone,
    day: 'numeric',
    month: 'long',
  }).format(wholeMinute(until));
  const time = afterWords(until, timeZone);
  return time === '00:00'
    ? `с ${day}`
    : `${day} после ${time} по твоему времени`;
};
