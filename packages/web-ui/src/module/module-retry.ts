import type { SlotState } from './module.types';

type Failure = Extract<SlotState, { status: 'failed' }>['reason'];

/** Отказы, где перезагрузка не нужна: код есть или ещё едет. */
export const retryStays = (reason: Failure): boolean =>
  reason === 'crashed' || reason === 'slow';

/**
 * «Повторить» отказавшего места. Упавший модуль показывается заново: код уже
 * есть; едущий долго — ждём дальше. Иначе — перезагрузка страницы: браузер
 * помнит неудачный `import()` до неё, а новый выпуск без неё не взять.
 */
export const retryModule = (
  reason: Failure,
  slot: { retry(): void },
  reload: () => void,
): void => {
  if (retryStays(reason)) slot.retry();
  else reload();
};
