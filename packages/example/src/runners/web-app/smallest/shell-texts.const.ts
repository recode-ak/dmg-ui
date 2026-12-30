import type { PageWords } from '../page-kit/page-words.types';

/** Слова каркаса: в разметке `.svelte` слов нет. */
export const SHELL_WORDS = {
  name: 'Задачник',
  menu: 'Разделы',
  offline: 'Нет связи',
  dataAt: 'Данные на',
  signedOut: 'Вход закончился',
  outdated: 'Вышло обновление',
  update: 'Обновить',
  open: 'Открыть',
  hide: 'Скрыть',
  close: 'Закрыть',
  unavailable: 'Сейчас недоступно',
  later: 'Попробуй позже',
  retry: 'Повторить',
  loading: 'Загружаем',
  slow: 'Загружаем дольше обычного',
  opens: 'Откроется, когда она появится',
  signIn: 'Войди, чтобы открыть',
  absent: 'Такой страницы нет',
  home: 'К началу',
} as const satisfies PageWords & Record<'name' | 'menu', string>;
