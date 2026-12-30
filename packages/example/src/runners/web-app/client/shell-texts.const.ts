import type { PageWords } from '../page-kit/page-words.types';

/** Слова каркаса web-приложения: в разметке `.svelte` слов нет. */
export const SHELL_WORDS = {
  enter: 'Войти',
  /** Гостю: кнопка называет, кем он станет. */
  iam: 'Я',
  rights: 'Сменить права',
  install: 'Добавить на главный экран',
  /** iPhone кнопки не даёт: где нажать — словами. */
  installSteps:
    'Нажми „Поделиться“ (в новых iPhone — под „…“), затем „На экран «Домой»“ и „Добавить“.',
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
  notes: 'Уведомления',
  more: 'ещё',
  hideAll: 'Скрыть все',
  onlyHere:
    'Здесь только то, что пришло, пока страница была открыта и на связи',
  absent: 'Такой страницы нет',
  home: 'К задачам',
} as const satisfies PageWords & Record<string, string>;
