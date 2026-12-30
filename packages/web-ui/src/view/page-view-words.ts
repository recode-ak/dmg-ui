import { CoreErrors } from 'dmg-core';
import type { PageViewState } from './page-view-state.types';

/**
 * Чтение, прерванное обрывом, ядро отдаёт дефектом сервера: это не отказ
 * приложения — область ещё не загружена.
 */
export const cut = ({ status, stale, view }: PageViewState): boolean =>
  status === 'refused' &&
  stale === 'offline' &&
  view?.refusal?.code === CoreErrors.SERVER_INTERNAL.code;

/**
 * Место этого состояния рисует слова области: экран или отказ приложения с
 * заметкой. Загрузка, ожидание связи, вход и «не открылось» слов не показывают —
 * решается только здесь: по нему `regionPlace` выбирает место, а клиент —
 * держать слова в области или строкой.
 */
export const drawsWords = (state: PageViewState): boolean => {
  switch (state.status) {
    case 'ready':
      return true;
    case 'refused':
      // На `UNAUTHORIZED` каркас ставит место входа (`regionPlace`).
      return (
        !cut(state) &&
        state.view?.refusal?.code !== CoreErrors.UNAUTHORIZED.code
      );
    case 'loading':
      return false;
    default:
      // Пустая без `failed` — «такой страницы нет» или закрытая.
      return !state.failed;
  }
};
