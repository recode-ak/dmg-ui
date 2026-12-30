import { PageRouteDef } from 'dmg-ui/web-ui';

/** Адреса разделов: все видимы — из них паспорта модулей строят меню. */
export const exampleWebAppRoutes: readonly PageRouteDef[] = [
  PageRouteDef.define({
    name: 'tasks',
    label: 'Задачи',
    description: 'Список своих задач.',
    visible: true,
    path: '/',
    entry: 'start',
  }),
  PageRouteDef.define({
    name: 'assigned',
    label: 'Поручения',
    description: 'Задачи, назначенные тебе.',
    visible: true,
    path: '/assigned',
    entry: 'assigned',
  }),
  PageRouteDef.define({
    name: 'user',
    label: 'Человек',
    description: 'Карточка пользователя.',
    visible: false,
    path: '/user',
    entry: 'user',
  }),
  PageRouteDef.define({
    name: 'profile',
    label: 'Профиль',
    description: 'Сводка учётной записи.',
    visible: true,
    path: '/profile',
    entry: 'profile',
  }),
  PageRouteDef.define({
    name: 'announcements',
    label: 'Объявления',
    description: 'Объявления всем.',
    visible: true,
    path: '/announcements',
    entry: 'announcements',
  }),
  PageRouteDef.define({
    name: 'faulty',
    label: 'Сбой при показе',
    description: 'Раздел падает при показе.',
    visible: true,
    path: '/faulty',
    entry: 'faulty',
  }),
  PageRouteDef.define({
    name: 'faultyLater',
    label: 'Сбой после показа',
    description: 'Раздел падает после нажатия.',
    visible: true,
    path: '/faulty-later',
    entry: 'faultyLater',
  }),
  PageRouteDef.define({
    name: 'missing',
    label: 'Без куска',
    description: 'Код раздела не приезжает с первого раза.',
    visible: true,
    path: '/missing',
    entry: 'missing',
  }),
];
