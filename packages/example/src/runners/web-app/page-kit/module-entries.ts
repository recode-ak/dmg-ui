import type { AnyUiModuleDef, AnyUiSetDef } from 'dmg-ui';
import {
  type ModuleCode,
  type ModuleEntry,
  ModulePages,
  type ModulePassport,
  type PageClient,
  type PageDrafts,
} from 'dmg-ui/web-ui';

/** Модуль и его код: `import()` с буквальным путём — отдельный кусок сборки. */
export type ModuleSource = readonly [
  AnyUiModuleDef,
  (pages: ModulePages, client: PageClient) => Promise<ModuleCode<HTMLElement>>,
];

type ModuleEntriesSpec = {
  readonly set: AnyUiSetDef;
  readonly modules: readonly ModuleSource[];
  readonly client: PageClient;
  readonly passports: readonly ModulePassport[];
  readonly drafts: PageDrafts;
  fault(module: string): void;
};

/** Паспорта → входы модулей; `ModulePages` — один на модуль на жизнь вкладки. */
export const moduleEntries = ({
  set,
  modules,
  client,
  passports,
  drafts,
  fault,
}: ModuleEntriesSpec): readonly ModuleEntry<HTMLElement>[] =>
  passports.map((passport) => {
    const found = modules.find(([def]) => def.name === passport.name);
    if (found === undefined) {
      throw new Error(`moduleEntries: у модуля ${passport.name} нет кода`);
    }
    const [def, code] = found;
    const pages = new ModulePages(client, def, {
      set,
      // Ни текста ошибки, ни адреса: только имя раздела.
      faults: () => fault(passport.name),
      drafts,
    });
    return { passport, load: () => code(pages, client) };
  });
