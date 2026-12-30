import type {
  ModuleEntry,
  ModulePassport,
  PageClient,
  PageDrafts,
} from 'dmg-ui/web-ui';
import { ExampleWebAppUiSetDef } from '../../../platform/ui';
import { moduleEntries } from '../page-kit/module-entries';
import { WEB_APP_MODULES } from '../smallest/web-app-modules';

/** Паспорта → входы модулей; таблица модулей — общая с наименьшим клиентом. */
export const webAppEntries = (
  client: PageClient,
  passports: readonly ModulePassport[],
  faults: (module: string) => void,
  drafts: PageDrafts,
): readonly ModuleEntry<HTMLElement>[] =>
  moduleEntries({
    set: ExampleWebAppUiSetDef,
    modules: WEB_APP_MODULES,
    client,
    passports,
    drafts,
    fault: faults,
  });

/** Входы, сообщающие о неудаче загрузки кода: не вышел ли новый выпуск. */
export const tellUnloaded = <Target>(
  entries: readonly ModuleEntry<Target>[],
  unloaded: () => void,
): readonly ModuleEntry<Target>[] =>
  entries.map(({ passport, load }) => ({
    passport,
    load: (attempt) =>
      load(attempt).catch((error) => {
        unloaded();
        throw error;
      }),
  }));
