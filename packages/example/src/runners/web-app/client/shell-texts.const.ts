import type { PageWords } from '../page-kit/page-words.types';

/** Слова каркаса web-приложения: в разметке `.svelte` слов нет. */
export const SHELL_WORDS = {
  enter: 'Войти',
  /** Гостю: кнопка называет, кем он станет. */
  iam: 'Я',
  rights: 'Сменить права',
  leave: 'Выйти',
  leaving: 'Выходим…',
  offline: 'Нет связи',
  dataAt: 'Данные на',
  signedOut: 'Вход закончился',
  outdated: 'Вышло обновление',
  update: 'Обновить',
  open: 'Открыть',
  hide: 'Скрыть',
  close: 'Закрыть',
  menu: 'Разделы',
  faults: 'Учебные сбои',
  unavailable: 'Сейчас недоступно',
  later: 'Попробуй позже',
  retry: 'Повторить',
  loading: 'Загружаем',
  slow: 'Загружаем дольше обычного',
  opens: 'Откроется, когда она появится',
  signIn: 'Войди, чтобы открыть',
  demo: 'Вход учебный, без пароля',
  absent: 'Такой страницы нет',
  home: 'К задачам',
} as const satisfies PageWords & Record<string, string>;
