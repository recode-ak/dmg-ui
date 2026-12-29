import { StoryDef } from 'dmg-ui';
import { AnnouncementsScreenDef } from './announcements.screen';

/** Сторис «Объявления»: один экран, доступный и без входа. */
export const ReadAnnouncementsStoryDef = StoryDef.define({
  name: 'readAnnouncements',
  label: 'Объявления',
  description: 'Гость или вошедший читает объявления.',
  hint: 'Прочитай объявления',
  callers: ['guest', 'user'],
  goal: 'чтобы узнать новости',
  start: AnnouncementsScreenDef,
  screens: [AnnouncementsScreenDef],
  outcomes: {
    closed: {
      label: 'Объявления прочитаны',
      description: 'Пользователь закрыл объявления.',
      exits: [AnnouncementsScreenDef.exits.closed],
    },
  },
});
