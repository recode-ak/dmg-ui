import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  AnnouncementsScreenDef,
  AnnouncementsUiModuleDef,
} from '../../../../platform/ui';

/** Код экрана «Объявлений» — в своём куске. */
export const announcementsCodes = (): CodeLoaders =>
  CodeLoaders.of(AnnouncementsUiModuleDef, [
    CodeLoader.screen(
      AnnouncementsScreenDef,
      async () =>
        new (
          await import('./shared/announcements.scode')
        ).AnnouncementsScreenCode(),
    ),
  ]);
