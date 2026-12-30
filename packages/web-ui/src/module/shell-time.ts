import type { PageSession } from '../client/page-client.types';

/** Время полос каркаса — «19:05», по языку и поясу контекста. */
export const shellTime = (
  { locale, timeZone }: PageSession['context'],
  at: number,
): string =>
  new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(at);
