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

/** С какого момента у человека: `1 января`, не в полночь — `22:00 31 декабря`. */
export const sinceWords = (until: Timestamp, timeZone: string): string => {
  const day = new Intl.DateTimeFormat(LANGUAGE, {
    timeZone,
    day: 'numeric',
    month: 'long',
  }).format(wholeMinute(until));
  const time = afterWords(until, timeZone);
  return time === '00:00' ? day : `${time} ${day}`;
};
