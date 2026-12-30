import { LOST_WORDS } from '../lost-words.const';
import type { PageWords } from '../page-kit/page-words.types';

/** Слова каркаса web-приложения: в разметке `.svelte` слов нет. */
export const SHELL_WORDS = {
  ...LOST_WORDS,
  enter: 'Войти',
  /** Имя кнопки настоящего входа; начинается с `enter` — его и видно узко. */
  telegram: 'Войти через Telegram',
  /** Имя узкой кнопки листа у гостя, когда вход — кнопкой рядом. */
  settings: 'Настройки',
  /** Гостю: кнопка называет, кем он станет. */
  iam: 'Я',
  rights: 'Сменить права',
  install: 'Добавить на главный экран',
  /** iPhone кнопки не даёт: где нажать — словами. */
  installSteps:
    'Нажми „Поделиться“ (в новых iPhone — под „…“), затем „На экран «Домой»“ и „Добавить“.',
  theme: 'Тема',
  themeSystem: 'Как в системе',
  themeLight: 'Светлая',
  themeDark: 'Тёмная',
  leave: 'Выйти',
  leaving: 'Выходим…',
  trying: 'Нет связи. Пробуем соединиться',
  unsent: 'Связь вернулась. Нажатое без неё не отправлено',
  dataAt: 'Данные на',
  signedOut: 'Вход закончился',
  outdated: 'Вышло обновление',
  update: 'Обновить',
  open: 'Открыть',
  hide: 'Скрыть',
  onScreen: 'на экране',
  close: 'Закрыть',
  menu: 'Разделы',
  faults: 'Учебные сбои',
  unavailable: 'Сейчас недоступно',
  later: 'Попробуй позже',
  loading: 'Загружаем',
  slow: 'Загружаем дольше обычного',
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
