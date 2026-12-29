import { describe, expect, it } from 'bun:test';
import {
  type ModuleEntry,
  type ModulePassport,
  ModulePassports,
  type PageClient,
  PageMemoryDrafts,
} from 'dmg-ui/web-ui';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { tellUnloaded, webAppEntries } from './web-app-entries';

const passports = ModulePassports.of(
  ExampleWebAppUiAppDef,
  exampleWebAppRoutes,
);
const client = {} as PageClient;
const DRAFTS = { store: new PageMemoryDrafts(), owner: () => 'o' };

describe('webAppEntries — модули каркаса', () => {
  it('на каждый паспорт — вход с загрузчиком', () => {
    const entries = webAppEntries(client, passports, () => {}, DRAFTS);

    expect(entries.map((entry) => entry.passport)).toEqual([...passports]);
  });

  it('паспорт без кода — ошибка сборки', () => {
    const [first] = passports;
    if (first === undefined) throw new Error('нет паспортов');

    expect(() =>
      webAppEntries(client, [{ ...first, name: 'unknown' }], () => {}, DRAFTS),
    ).toThrow(/unknown/);
  });
});

describe('tellUnloaded — неудача загрузки кода', () => {
  it('сказана, а отказ доходит до места; удача молчит', async () => {
    const calls: string[] = [];
    const made = {} as Awaited<ReturnType<ModuleEntry<never>['load']>>;
    const passport = passports[0] as ModulePassport;
    const [entry] = tellUnloaded(
      [
        {
          passport,
          load: async (attempt) => {
            if (attempt === 0) throw new Error('нет куска');
            return made;
          },
        },
      ],
      () => calls.push('unloaded'),
    );

    await expect(entry?.load(0)).rejects.toThrow('нет куска');
    expect(await entry?.load(1)).toBe(made);
    expect(calls).toEqual(['unloaded']);
    expect(entry?.passport).toBe(passport);
  });
});
