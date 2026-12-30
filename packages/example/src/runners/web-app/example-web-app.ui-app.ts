import { UiAppDef } from 'dmg-ui';
import { PAGE_CHANNEL } from 'dmg-ui/web-ui';
import {
  AnnouncementsScreenDef,
  AssignedTasksScreenDef,
  CheckProfileStoryDef,
  ExampleWebAppUiSetDef,
  FaultyScreenDef,
  FinishTasksStoryDef,
  FollowAssignedStoryDef,
  MissingScreenDef,
  OpenFaultyStoryDef,
  OpenMissingStoryDef,
  PlanTasksStoryDef,
  ProfileSummaryScreenDef,
  ReadAnnouncementsStoryDef,
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
  UserCardScreenDef,
  ViewUserStoryDef,
} from '../../platform/ui';
import { EXAMPLE_PEOPLE } from '../web/common/example-people.const';

/**
 * Чья карточка открывается из меню: первый из людей раннера. Свою видит он
 * сам; остальным домен отвечает отказом — по праву «сам или администратор».
 */
export const SHOWN_USER = EXAMPLE_PEOPLE[0]?.uuid ?? '';

/**
 * Приложение web-приложения: сторис и уведомления раннера web без меню «Начать
 * работу» (его разделы — меню каркаса), сторис учебных разделов без домена и
 * вход на каждый раздел меню.
 */
export const ExampleWebAppUiAppDef = UiAppDef.define({
  name: 'exampleWebApp',
  label: 'Учебное web-приложение',
  description: 'Разделы на Svelte, React и без фреймворка на одной странице.',
  set: ExampleWebAppUiSetDef,
  channel: PAGE_CHANNEL,
  stories: [
    PlanTasksStoryDef,
    FinishTasksStoryDef,
    FollowAssignedStoryDef,
    ViewUserStoryDef,
    CheckProfileStoryDef,
    ReadAnnouncementsStoryDef,
    OpenFaultyStoryDef,
    OpenMissingStoryDef,
  ],
  notifications: [TaskAssignedNotificationDef, TaskCompletedNotificationDef],
  entries: {
    start: {
      label: 'Задачи',
      description: 'Список своих задач с начала.',
      address: TaskListScreenDef.at({ page: 0 }),
    },
    assigned: {
      label: 'Поручения',
      description: 'Задачи, назначенные тебе другими.',
      address: AssignedTasksScreenDef.at({}),
    },
    user: {
      label: 'Человек',
      description: 'Карточка первого из учебных людей.',
      address: UserCardScreenDef.at({ userId: SHOWN_USER }),
    },
    profile: {
      label: 'Профиль',
      description: 'Сводка своей учётной записи.',
      address: ProfileSummaryScreenDef.at({}),
    },
    announcements: {
      label: 'Объявления',
      description: 'Объявления всем; читать можно без входа.',
      address: AnnouncementsScreenDef.at({}),
    },
    faulty: {
      label: 'Сбой при показе',
      description: 'Раздел, вид которого падает при показе.',
      address: FaultyScreenDef.at({ when: 'show' }),
    },
    faultyLater: {
      label: 'Сбой после показа',
      description: 'Раздел, вид которого падает после нажатия.',
      address: FaultyScreenDef.at({ when: 'later' }),
    },
    missing: {
      label: 'Без куска',
      description: 'Раздел, код которого не приезжает с первого раза.',
      address: MissingScreenDef.at({}),
    },
  },
});
