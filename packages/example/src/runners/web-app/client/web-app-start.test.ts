import { describe, expect, it } from 'bun:test';
import type { AnyNotificationDef, AnyPlugDef, AnyScreenDef } from 'dmg-ui';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { loadAppCodes, startWebApp } from './web-app-start';

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

const setup = () => {
  const connected = Promise.withResolvers<string>();
  const loaded = Promise.withResolvers<void>();
  const calls: string[] = [];
  const done = startWebApp({
    connect: () => connected.promise,
    load: () => loaded.promise,
    ready: async (end) => {
      calls.push(`ready ${end}`);
    },
    failed: () => calls.push('failed'),
  });
  return { connected, loaded, calls, done };
};

describe('startWebApp — запуск страницы', () => {
  it('ready не зовётся, пока не загружены все коды и нет соединения', async () => {
    const t = setup();

    t.connected.resolve('end');
    await turn();
    expect(t.calls).toEqual([]);

    t.loaded.resolve();
    await t.done;
    expect(t.calls).toEqual(['ready end']);
  });

  it('код не приехал — failed, не дожидаясь соединения', async () => {
    const t = setup();

    t.loaded.reject(new Error('нет куска'));
    await t.done;

    expect(t.calls).toEqual(['failed']);
  });
});

describe('loadAppCodes — все коды приложения', () => {
  it('экраны, уведомления и вклады уведомлений — из реестра', async () => {
    const codes = webAppCodes(ExampleWebAppUiAppDef);
    const asked: string[] = [];
    const ask = (def: AnyScreenDef | AnyNotificationDef | AnyPlugDef) => {
      asked.push(def.name);
      return Promise.resolve(undefined as never);
    };

    await loadAppCodes(ExampleWebAppUiAppDef, {
      set: codes.set,
      has: (def) => codes.has(def),
      screen: ask,
      notification: ask,
      plug: ask,
    });

    const { modules } = ExampleWebAppUiAppDef.set;
    const expected = [
      ...modules.flatMap((module) => module.screens),
      ...ExampleWebAppUiAppDef.notifications,
      ...ExampleWebAppUiAppDef.notifications.flatMap((def) =>
        codes.set.plugsOf(def),
      ),
    ].map((def) => def.name);
    expect(asked).toEqual(expected);
    expect(asked.length).toBeGreaterThan(8);
  });
});
