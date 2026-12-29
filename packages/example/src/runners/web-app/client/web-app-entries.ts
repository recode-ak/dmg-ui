import type { AnyUiModuleDef } from 'dmg-ui';
import {
  type ModuleCode,
  type ModuleEntry,
  ModulePages,
  type ModulePassport,
  type PageClient,
  type PageDrafts,
} from 'dmg-ui/web-ui';
import {
  AnnouncementsUiModuleDef,
  ExampleWebAppUiSetDef,
  FaultyUiModuleDef,
  MissingUiModuleDef,
  ProfileUiModuleDef,
  TodoUiModuleDef,
  UsersUiModuleDef,
} from '../../../platform/ui';

type Code = (
  pages: ModulePages,
  client: Pick<PageClient, 'call'>,
) => Promise<ModuleCode<HTMLElement>>;

/** Код раздела — отдельным куском: `import()` с буквальным путём. */
const MODULES: readonly (readonly [AnyUiModuleDef, Code])[] = [
  [
    TodoUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/todo/web-app')).todoModule(pages),
  ],
  [
    UsersUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/users/web-app')).usersModule(pages),
  ],
  [
    ProfileUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/profile/web-app')).profileModule(pages),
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

/** Паспорта → входы модулей; `ModulePages` — один на модуль на жизнь вкладки. */
export const webAppEntries = (
  client: PageClient,
  passports: readonly ModulePassport[],
  faults: (error: unknown) => void,
  drafts: PageDrafts,
): readonly ModuleEntry<HTMLElement>[] =>
  passports.map((passport) => {
    const found = MODULES.find(([def]) => def.name === passport.name);
    if (found === undefined) {
      throw new Error(`webAppEntries: у модуля ${passport.name} нет кода`);
    }
    const [def, code] = found;
    const pages = new ModulePages(client, def, {
      set: ExampleWebAppUiSetDef,
      faults,
      drafts,
    });
    return { passport, load: () => code(pages, client) };
  });
