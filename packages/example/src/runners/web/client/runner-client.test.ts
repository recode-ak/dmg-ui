import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { PageReconnector } from 'dmg-ui/web-ui';
import { RunnerClient } from './runner-client';
import type { RunnerClientEnv } from './runner-client.types';
import { FakeDocument } from './testing/fake-document';

/** Страница, чей сокет молчит: клиент ждёт соединения, слушатели уже стоят. */
const page = () => {
  FakeDocument.install();
  const listeners = new Map<string, () => void>();
  const visibility = { visibilityState: 'visible' };
  const env = {
    browser: {
      addEventListener: (type: string, listener: () => void) => {
        listeners.set(type, listener);
      },
      document: visibility,
    },
    root: FakeDocument.element('body'),
    connect: () => ({ close: () => {} }),
    reload: () => {},
    log: () => {},
  } as unknown as RunnerClientEnv;
  const done = new RunnerClient(env).start();
  const close = async () => {
    listeners.get('pagehide')?.();
    await done;
  };
  return { listeners, visibility, close };
};

afterEach(() => FakeDocument.restore());

describe('RunnerClient — возврат сети', () => {
  it('online и возврат на вкладку — now(); скрытие вкладки — нет', async () => {
    const now = spyOn(PageReconnector.prototype, 'now');
    const { listeners, visibility, close } = page();

    listeners.get('online')?.();
    listeners.get('visibilitychange')?.();
    expect(now).toHaveBeenCalledTimes(2);
    visibility.visibilityState = 'hidden';
    listeners.get('visibilitychange')?.();
    expect(now).toHaveBeenCalledTimes(2);

    now.mockRestore();
    await close();
  });
});
