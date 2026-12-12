import type { Logger } from 'dmg-core/app';
import type { UiObserver, UiRecord } from '../runtime/ui-observer.types';

/** Источник записей наблюдателя в логе. */
const LOG_SOURCE = 'dmg-ui';

/**
 * Наблюдатель UI в лог сборки (D-UI-171): запись `defect` — `logger.error` с
 * безопасным текстом записи, в `meta` — узел, экземпляр и след (данных
 * человека в `UiRecord` нет). Прочие записи — не в лог: журнал операций ведёт
 * свой наблюдатель. Нужен исполнителю экранов (`ScreenRuntime`, беседа) и
 * действиям уведомления: их дефект иначе виден только наблюдателю, и человек
 * видит «Внутренняя ошибка» без причины в логе. `UiNotifier` дефект кода
 * уведомления пишет в лог сам — ему этот наблюдатель дал бы вторую строку.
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
