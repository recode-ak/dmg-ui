import { REFUSAL_LOG_MS } from './page-server.const';

/**
 * Запись в лог об отказе постороннему — не чаще раза в час на причину, без
 * таймеров: по часам при отказе. Причины — фиксированные слова сервера, а не
 * строки клиента: карта не растёт. Раз за жизнь сервера мало: первый же
 * сканер навсегда спрятал бы настоящую ошибку настройки.
 * @see ./page-log-throttle.test.ts
 */
export class PageLogThrottle {
  private readonly written = new Map<string, number>();

  constructor(
    private readonly clock: { now(): number } = { now: () => Date.now() },
  ) {}

  /** Пора ли писать об этой причине; да — отсчёт часа начат заново. */
  due(reason: string): boolean {
    const now = this.clock.now();
    const before = this.written.get(reason);
    // Часы ушли назад — пишем: иначе причина молчала бы дольше часа.
    if (
      before !== undefined &&
      now >= before &&
      now - before < REFUSAL_LOG_MS
    ) {
      return false;
    }
    this.written.set(reason, now);
    return true;
  }
}
