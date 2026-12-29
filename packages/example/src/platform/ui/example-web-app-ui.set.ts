import { ExampleAppDef } from 'dmg-core/testing/example';
import { UiSetDef } from 'dmg-ui';
import { AnnouncementsUiModuleDef } from './announcements/announcements.ui-module';
import { FaultyUiModuleDef } from './faulty/faulty.ui-module';
import { MissingUiModuleDef } from './missing/missing.ui-module';
import { ProfileUiModuleDef } from './profile/profile.ui-module';
import { TodoUiModuleDef } from './todo/todo.ui-module';
import { UsersUiModuleDef } from './users/users.ui-module';

/**
 * Набор UI web-приложения: модули учебного набора и учебные модули без
 * домена: объявления и два, на которых виден сбой раздела.
 */
export const ExampleWebAppUiSetDef = UiSetDef.define({
  name: 'exampleWebAppUi',
  label: 'UI учебного web-приложения',
  description: 'Набор UI-модулей web-приложения.',
  app: ExampleAppDef,
  modules: [
    TodoUiModuleDef,
    UsersUiModuleDef,
    ProfileUiModuleDef,
    AnnouncementsUiModuleDef,
    FaultyUiModuleDef,
    MissingUiModuleDef,
  ],
});
