import { describe, expect, it } from 'bun:test';
import { startWebApp } from './web-app-start';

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
