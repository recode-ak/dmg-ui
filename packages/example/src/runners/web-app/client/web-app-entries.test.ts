import { describe, expect, it } from 'bun:test';
import {
  ModulePassports,
  type PageClient,
  PageMemoryDrafts,
} from 'dmg-ui/web-ui';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppEntries } from './web-app-entries';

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
