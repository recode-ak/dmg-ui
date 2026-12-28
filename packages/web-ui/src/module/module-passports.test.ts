import { describe, expect, test } from 'bun:test';
import type { AnyUiAppDef } from 'dmg-ui';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  examplePagesRoutes,
  ProfileSummaryScreenDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { PageRouteDef } from '../url/page-route-def';
import { ModulePassports } from './module-passports';

const route = (path: string, entry: string, visible = false) =>
  PageRouteDef.define({
    name: entry,
    label: `Пункт ${entry}`,
    description: 'Маршрут теста.',
    visible,
    path,
    entry,
  });

/** Приложение с входами в два модуля: паспорту нужны только набор и входы. */
const app = {
  name: 'twoModules',
  set: ExampleUiSetDef,
  entries: {
    tasks: { address: TaskListScreenDef.at({ page: 0 }) },
    me: { address: ProfileSummaryScreenDef.at({}) },
  },
} as unknown as AnyUiAppDef;

describe('ModulePassports', () => {
  test('по паспорту на модуль набора; адреса и меню — из маршрутов его экранов', () => {
    const passports = ModulePassports.of(
      ExamplePagesUiAppDef,
      examplePagesRoutes,
    );

    expect(passports.map((passport) => passport.name)).toEqual(
      ExampleUiSetDef.modules.map((module) => module.name),
    );
    expect(passports.find((p) => p.name === 'todo')).toStrictEqual({
      contract: 1,
      name: 'todo',
      label:
        ExampleUiSetDef.modules.find((m) => m.name === 'todo')?.label ?? '',
      routes: ['/', '/assigned', '/menu'],
      menu: [
        { label: 'Мои задачи', href: '/' },
        { label: 'Назначенные мне', href: '/assigned' },
        { label: 'Начать работу', href: '/menu' },
      ],
    });
    expect(passports.find((p) => p.name === 'users')?.menu).toEqual([]);
  });

  test('невидимый маршрут — адрес без пункта меню', () => {
    const passports = ModulePassports.of(app, [route('/me', 'me')]);
    const profile = passports.find((p) => p.name === 'profile');

    expect(profile?.routes).toEqual(['/me']);
    expect(profile?.menu).toEqual([]);
  });

  test('одинаковый адрес у двух модулей — бросок', () => {
    expect(() =>
      ModulePassports.of(app, [route('/a', 'tasks'), route('/a', 'me')]),
    ).toThrow('/a');
    expect(() =>
      ModulePassports.of(app, [
        route('/x/:page', 'tasks'),
        route('/x/y', 'me'),
      ]),
    ).toThrow('/x/y');
  });

  test('маршрут на неизвестный вход и пункт меню с параметром — бросок', () => {
    expect(() => ModulePassports.of(app, [route('/a', 'nope')])).toThrow(
      'nope',
    );
    expect(() =>
      ModulePassports.of(app, [route('/x/:page', 'tasks', true)]),
    ).toThrow('/x/:page');
  });
});
