import { describe, expect, it } from 'bun:test';
import { ModulePassports } from 'dmg-ui/web-ui';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { menuOf } from './menu-of';

const passports = ModulePassports.of(
  ExampleWebAppUiAppDef,
  exampleWebAppRoutes,
);
const TRIAL = ['/faulty', '/faulty-later', '/missing'];

describe('menuOf — меню одно всем', () => {
  it('меню — рабочие разделы без «Человека», пробы сбоев — своим списком', () => {
    const { main, trial } = menuOf(passports);

    expect(trial.map((item) => item.href)).toEqual(TRIAL);
    expect(main.map((item) => item.label)).toEqual([
      'Задачи',
      'Профиль',
      'Объявления',
    ]);
  });
});
