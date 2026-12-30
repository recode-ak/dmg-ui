import { describe, expect, it } from 'bun:test';
import { ModulePassports } from 'dmg-ui/web-ui';
import { exampleWebAppRoutes } from './example-web-app.routes';
import { ExampleWebAppUiAppDef } from './example-web-app.ui-app';
import { webAppCodes } from './web-app-codes';

describe('приложение web-приложения', () => {
  it('паспорта шести модулей, пункт меню — у всех, кроме пользователей', () => {
    const passports = ModulePassports.of(
      ExampleWebAppUiAppDef,
      exampleWebAppRoutes,
    );

    expect(passports.map((p) => p.name)).toEqual([
      'todo',
      'users',
      'profile',
      'announcements',
      'faulty',
      'missing',
    ]);
    expect(
      passports.filter((p) => p.menu.length === 0).map((p) => p.name),
    ).toEqual(['users']);
  });

  it('код каждого экрана приложения собирается', async () => {
    const codes = webAppCodes(ExampleWebAppUiAppDef);
    const screens = ExampleWebAppUiAppDef.set.modules.flatMap(
      (module) => module.screens,
    );

    for (const screen of screens) await codes.screen(screen);
    expect(screens).toHaveLength(9);
  });
});
