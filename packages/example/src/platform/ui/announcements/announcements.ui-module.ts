import { UiModuleDef } from 'dmg-ui';
import { AnnouncementsScreenDef } from './read-announcements/announcements.screen';
import { ReadAnnouncementsStoryDef } from './read-announcements/read-announcements.story';

/** Учебный UI-модуль web-приложения: то, что видно без входа. */
export const AnnouncementsUiModuleDef = UiModuleDef.define({
  name: 'announcements',
  label: 'Объявления',
  description:
    'Учебный модуль без серверных данных: объявления читает и гость, записать себе в задачи — вошедший.',
  screens: [AnnouncementsScreenDef],
  stories: [ReadAnnouncementsStoryDef],
});
