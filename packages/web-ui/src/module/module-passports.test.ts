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
  stories: [],
  entries: {
    tasks: { address: TaskListScreenDef.at({ page: 0 }) },
    me: { address: ProfileSummaryScreenDef.at({}) },
  },
} as unknown as AnyUiAppDef;

describe('ModulePassports', () => {
  test('по паспорту на модуль с экраном приложения; адреса и меню — из маршрутов его экранов', () => {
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
        { label: 'Поручения', href: '/assigned' },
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

describe('ModulePassports — только модули с экраном приложения (D-UI-284)', () => {
  /** Приложение с входами `entries`; сторис нет. */
  const part = (entries: object) =>
    ({
      name: 'part',
      set: ExampleUiSetDef,
      stories: [],
      entries,
    }) as unknown as AnyUiAppDef;
  const tasks = { address: TaskListScreenDef.at({ page: 0 }) };
  const me = { address: ProfileSummaryScreenDef.at({}) };
  const names = (app: AnyUiAppDef, routes: readonly PageRouteDef[] = []) =>
    ModulePassports.of(app, routes).map((passport) => passport.name);

  test('модуль без экранов приложения — паспорта нет', () => {
    expect(names(part({ tasks }), [route('/', 'tasks')])).toEqual(['todo']);
  });

  test('экран только через вход — паспорт есть', () => {
    expect(names(part({ me }))).toEqual(['profile']);
  });

  test('экран без маршрутов — паспорт без адресов и меню', () => {
    expect(ModulePassports.of(part({ tasks }), [])).toEqual([
      expect.objectContaining({ name: 'todo', routes: [], menu: [] }),
    ]);
  });

  test('порядок — как в наборе, а не входов', () => {
    expect(names(part({ me, tasks }))).toEqual(
      ExampleUiSetDef.modules
        .map((module) => module.name)
        .filter((name) => name === 'todo' || name === 'profile'),
    );
    expect(names(part({ me, tasks }))).toHaveLength(2);
  });
});
