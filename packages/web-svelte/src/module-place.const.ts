import type { ModulePlaceTexts } from './module-place.types';

/** Сколько место ждёт модуль от начала загрузки до показа, мс. */
export const MODULE_PLACE_LIMIT_MS = 10_000;

/** Слова места, пока продукт не дал своих. */
export const MODULE_PLACE_TEXTS: ModulePlaceTexts = {
  loading: 'Загружаем',
  failed: 'Сейчас недоступно. Попробуй позже',
  retry: 'Повторить',
  waiting: 'Нет связи. Откроется, когда она появится',
  signedOut: 'Войди, чтобы открыть',
  slow: 'Загружаем дольше обычного',
};
