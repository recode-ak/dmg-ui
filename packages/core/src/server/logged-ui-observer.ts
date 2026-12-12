import type { Logger } from 'dmg-core/app';
import type { UiObserver, UiRecord } from '../runtime/ui-observer.types';

/** Источник записей наблюдателя в логе. */
const LOG_SOURCE = 'dmg-ui';

/**
 * Наблюдатель UI в лог сборки (D-UI-171): дефект кода экрана или
 * уведомления — `logger.error` с безопасным текстом записи, в `meta` — узел,
 * экземпляр и след (данных человека в `UiRecord` нет). Прочие записи — не в
 * лог: журнал операций ведёт свой наблюдатель. Пустой наблюдатель прячет
 * дефекты: человек видит «Внутренняя ошибка», а причины нет нигде.
 * @see packages/core/src/server/logged-ui-observer.test.ts
 */
export class LoggedUiObserver implements UiObserver {
  constructor(private readonly logger: Logger) {}

  record(entry: UiRecord): void {
    if (entry.kind !== 'defect') return;
    const { text, ...meta } = entry;
    this.logger.error(LOG_SOURCE, text, meta);
  }
}
