import { describe, expect, it } from 'bun:test';
import type { AppCodeLoaders } from 'dmg-ui';
import { type PageEnv, startPage } from './page-start';

const WORDS = { unavailable: 'Нет', later: 'Позже', retry: 'Ещё раз' };
const CODES = {} as AppCodeLoaders;

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

type Node = {
  tag: string;
  textContent: string;
  onclick?: () => void;
};

/** Сокет, который не открывается: `drop` — закрытие до `hello`. */
const deadSocket = () => {
  const socket = {
    onclose: undefined as ((event: { code: number }) => void) | undefined,
    send: () => {},
    close: () => {},
    drop: () => socket.onclose?.({ code: 1006 }),
  };
  return socket;
};

const page = () => {
  const seen: string[] = [];
  const drawn: Node[] = [];
  const sockets: ReturnType<typeof deadSocket>[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const env: PageEnv = {
    browser: {
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        listeners.set(type, listener);
      },
    } as unknown as Window,
    root: {
      ownerDocument: {
        createElement: (tag: string) => ({ tag, textContent: '' }),
      },
      replaceChildren: (...nodes: Node[]) => {
        drawn.push(...nodes);
      },
    } as unknown as HTMLElement,
    origin: 'http://example.test',
    connect: () => {
      seen.push('socket');
      const socket = deadSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    reload: () => seen.push('reload'),
    log: (text) => seen.push(text),
  };
  return { env, seen, drawn, sockets, listeners };
};

describe('startPage — запуск страницы', () => {
  it('admit — раньше первого соединения', async () => {
    const { env, seen, listeners } = page();
    const admitted = Promise.withResolvers<void>();

    const done = startPage(env, {
      words: WORDS,
      load: async () => CODES,
      ready: async () => {},
      admit: () => {
        seen.push('admit');
        return admitted.promise;
      },
    });
    await turn();
    expect(seen).toEqual(['admit']);

    admitted.resolve();
    await turn();
    expect(seen).toEqual(['admit', 'socket']);

    listeners.get('pagehide')?.({});
    await done;
  });

  it('код не загрузился — слова и «Повторить», страница перезагружается', async () => {
    const { env, seen, drawn } = page();
    let ready = false;

    await startPage(env, {
      words: WORDS,
      load: () => Promise.reject(new Error('нет куска')),
      ready: async () => {
        ready = true;
      },
    });

    expect(ready).toBe(false);
    expect(drawn.map(({ tag, textContent }) => [tag, textContent])).toEqual([
      ['h1', WORDS.unavailable],
      ['p', WORDS.later],
      ['button', WORDS.retry],
    ]);
    drawn[2]?.onclick?.();
    expect(seen).toContain('reload');
    expect(seen).toContain('Сбой страницы');
  });

  it('lost — на каждую неудачную попытку соединиться', async () => {
    const { env, sockets, listeners } = page();
    let lost = 0;

    const done = startPage(env, {
      words: WORDS,
      load: async () => CODES,
      ready: async () => {},
      lost: () => {
        lost += 1;
      },
    });
    await turn();
    expect(lost).toBe(0);
    sockets[0]?.drop();
    await turn();

    expect(lost).toBe(1);
    listeners.get('pagehide')?.({});
    await done;
  });
});
