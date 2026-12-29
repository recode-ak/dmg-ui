import { describe, expect, it } from 'bun:test';
import { ModulePassports } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { menuOf, type Viewer } from './menu-of';

const passports = ModulePassports.of(
  ExampleWebAppUiAppDef,
  exampleWebAppRoutes,
);
const [anna = '', boris = ''] = EXAMPLE_PEOPLE.map((person) => person.uuid);
const labels = (viewer: Viewer) =>
  menuOf(passports, viewer).map((item) => item.label);
const ALL = passports.flatMap((p) => p.menu.map((item) => item.label));
const WITHOUT_CARD = ALL.filter((label) => label !== 'Человек');

describe('menuOf — меню по правам', () => {
  it.each([
    ['гость', { roles: [] }, WITHOUT_CARD],
    ['Анна — её карточка', { uuid: anna, roles: [] }, ALL],
    ['Борис', { uuid: boris, roles: [] }, WITHOUT_CARD],
    ['Борис-администратор', { uuid: boris, roles: ['admin'] }, ALL],
    [
      'администратор среди двух ролей',
      { uuid: boris, roles: ['editor', 'admin'] },
      ALL,
    ],
    [
      'одна выбранная роль из двух',
      { uuid: boris, roles: ['editor'] },
      WITHOUT_CARD,
    ],
  ])('%s', (_who, viewer, expected) => {
    expect(labels(viewer)).toEqual(expected);
  });
});
