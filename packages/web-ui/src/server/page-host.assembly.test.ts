import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import type { AnyUiAppDef } from 'dmg-ui';
import { ExamplePagesUiAppDef, ExampleUiSetDef } from 'dmg-ui/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { ExampleStubUiAppDef, T0 } from 'dmg-ui/testing/fixtures';
import { PageHost } from './page-host';

// Сборка серверной половины страничного канала: приложение другого канала —
// ошибка сборки, бросок (ERR-01), как у диалогового канала.

const tmp = useTempDir('dmg-ui-page-assembly-');

describe('PageHost — приложение другого канала', () => {
  test('бросок с именем канала', () => {
    const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
    const example = new ExampleApp(
      { mode: 'test', dataDir: tmp().path, users: [testUuid(1)] },
      { ...context, clock: () => T0 },
    );
    const server = new UiServer({
      set: ExampleUiSetDef,
      dispatch: new ApiAppDispatch(example.api),
      context,
    });

    expect(
      () =>
        new PageHost({
          app: ExampleStubUiAppDef,
          server,
          tokens: async () => undefined,
          callers: example.callers,
          places: {
            place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
          },
          logger: context.logger,
        }),
    ).toThrow('канала dmg-ui-stub, а не dmg-ui-pages');
  });
});

describe('PageHost — приложение сервера (D-UI-284)', () => {
  const build = (app?: AnyUiAppDef) => {
    const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
    const example = new ExampleApp(
      { mode: 'test', dataDir: tmp().path, users: [testUuid(1)] },
      { ...context, clock: () => T0 },
    );
    const server = new UiServer({
      set: ExampleUiSetDef,
      dispatch: new ApiAppDispatch(example.api),
      context,
      ...(app === undefined ? {} : { app }),
    });
    return () =>
      new PageHost({
        app: ExamplePagesUiAppDef,
        server,
        tokens: async () => undefined,
        callers: example.callers,
        places: {
          place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
        },
        logger: context.logger,
      });
  };

  test('сервер без app — бросок с полем и тем, что в него передать', () => {
    expect(build()).toThrow(
      `PageHost: у сервера нет поля app — передайте приложение ${ExamplePagesUiAppDef.name}: new UiServer({ app, set: app.set, … })`,
    );
  });

  test('сервер другого приложения — бросок с обоими именами', () => {
    expect(build(ExampleStubUiAppDef)).toThrow(
      `PageHost: сервер собран с приложением ${ExampleStubUiAppDef.name}, а не ${ExamplePagesUiAppDef.name}`,
    );
  });

  test('другой объект приложения с тем же именем — бросок', () => {
    const twin: AnyUiAppDef = Object.create(ExamplePagesUiAppDef);

    expect(build(twin)).toThrow(
      `PageHost: сервер собран с приложением ${ExamplePagesUiAppDef.name}, а не ${ExamplePagesUiAppDef.name}`,
    );
  });

  test('сервер того же приложения — собирается', () => {
    expect(build(ExamplePagesUiAppDef)).not.toThrow();
  });
});
