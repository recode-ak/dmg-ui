import {
  AnnouncementsUiModuleDef,
  FaultyUiModuleDef,
  MissingUiModuleDef,
  ProfileUiModuleDef,
  TodoUiModuleDef,
  UsersUiModuleDef,
} from '../../../platform/ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ModuleSource } from '../page-kit/module-entries';

/** Имя человека примера по id. */
const nameOf = (uuid: string): string =>
  EXAMPLE_PEOPLE.find((person) => person.uuid === uuid)?.name ??
  'другой человек';

/** Код раздела — отдельным куском: `import()` с буквальным путём. */
export const WEB_APP_MODULES: readonly ModuleSource[] = [
  [
    TodoUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/todo/web-app')).todoModule(
        pages,
        nameOf,
      ),
  ],
  [
    UsersUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/users/web-app')).usersModule(
        pages,
        nameOf,
      ),
  ],
  [
    ProfileUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/profile/web-app')).profileModule(
        pages,
        nameOf,
        { accountSection: 'card' },
      ),
  ],
  [
    AnnouncementsUiModuleDef,
    async (pages, client) =>
      (await import('../modules/announcements')).announcementsModule(
        pages,
        client,
      ),
  ],
  [
    FaultyUiModuleDef,
    async (pages) => (await import('../modules/faulty')).faultyModule(pages),
  ],
  [
    MissingUiModuleDef,
    async (pages) => (await import('../modules/missing')).missingModule(pages),
  ],
];
