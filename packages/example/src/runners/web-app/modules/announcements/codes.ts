import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  AnnouncementsScreenDef,
  AnnouncementsUiModuleDef,
} from '../../../../platform/ui';
import { AnnouncementsScreenCode } from './read-announcements/announcements.scode';

/** Код экрана «Объявлений». */
export const announcementsCodes = (): CodeLoaders =>
  CodeLoaders.of(AnnouncementsUiModuleDef, [
    CodeLoader.screen(
      AnnouncementsScreenDef,
      async () => new AnnouncementsScreenCode(),
    ),
  ]);
