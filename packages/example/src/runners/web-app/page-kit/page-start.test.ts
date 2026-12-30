import { describe, expect, it } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import type { AppCodeLoaders } from 'dmg-ui';
import { type ModuleEntry, PageWire } from 'dmg-ui/web-ui';
import { MemoryPageHistory } from 'dmg-ui/web-ui/testing';
import { exampleCodes } from '../../example-codes';
import { examplePagesRoutes } from '../../web/example-pages.routes';
import { ExamplePagesUiAppDef } from '../../web/example-pages.ui-app';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { exampleWorld, TOKEN_ANNA } from '../../web/testing/example-world';
import { StepPlace } from '../../web/view/step-place';
import { startClient } from '../smallest/start-client';
import { RELEASE_WAIT_MS } from './page-release';
import { openPage, type PageEnv, startPage } from './page-start';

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

const tmp = useTempDir('page-start-');

const ENTRY = 'http://example.test/_app-1a2b.js';

/** Открытая страница на настоящем клиенте; `asked` — запросы к серверу. */
const opened = async (tag: { src: string } | null = { src: ENTRY }) => {
  const { env } = page();
  const asked: [string, RequestInit | undefined][] = [];
  let markup: { src: string } | null = tag;
  let status = 404;
  Object.assign(env.browser, {
    document: { querySelector: () => markup ?? null },
    fetch: async (url: string, init?: RequestInit) => {
      asked.push([url, init]);
      return new Response(null, { status });
    },
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
  const world = exampleWorld(tmp().path);
  const connect = async () => {
    const connected = await new PageWire(world.host).connect(TOKEN_ANNA);
    if (!connected.ok) throw new Error('нет соединения');
    return connected.value;
  };
  const end = await connect();
  const failing: ModuleEntry<HTMLElement>[] = [
    {
      passport: {} as ModuleEntry<HTMLElement>['passport'],
      load: () => Promise.reject(new Error('нет куска')),
    },
  ];
  const { client, shell, boot } = openPage(env, {
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    placements: [],
    end,
    history: new MemoryPageHistory(),
    stepPlace: StepPlace.key,
    reviveSubject: exampleSubjectWire.revive,
    notes: () => Promise.reject(new Error('нет слов')),
    entries: () => failing,
  });
  // Что каркас получил: загрузчики, обёрнутые проверкой выпуска.
  const { spec } = shell as unknown as {
    spec: {
      entries: readonly ModuleEntry<HTMLElement>[];
      notes(): Promise<unknown>;
    };
  };
  // Разметку каркас потом сносит вместе с тегом.
  markup = null;
  return {
    asked,
    client,
    boot,
    browser: env.browser,
    shell,
    spec,
    server: (next: number) => {
      status = next;
    },
    drop: async () => {
      end.close();
      await turn();
    },
    back: async () => {
      client.attach(await connect());
      await turn();
    },
  };
};

describe('openPage — новый выпуск', () => {
  it('первое соединение не спрашивает', async () => {
    const { asked } = await opened();

    await turn();

    expect(asked).toEqual([]);
  });

  it('возврат после обрыва — HEAD своего входа мимо кэша; 404 — полоса', async () => {
    const { asked, shell, drop, back } = await opened();

    await drop();
    expect(asked).toEqual([]);
    await back();

    expect(asked.map(([url]) => url)).toEqual([ENTRY]);
    const [, init] = asked[0] ?? [];
    expect(init).toMatchObject({ method: 'HEAD', cache: 'no-store' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(RELEASE_WAIT_MS).toBe(10_000);
    expect(shell.notice().outdated).toBe(true);
  });

  it('вход на месте — полосы нет', async () => {
    const { asked, shell, server, drop, back } = await opened();
    server(200);

    await drop();
    await back();

    expect(asked).toHaveLength(1);
    expect(shell.notice().outdated).toBe(false);
  });

  it.each([
    [
      'модуль',
      (spec: Awaited<ReturnType<typeof opened>>['spec']) =>
        spec.entries[0]?.load(1) ?? Promise.resolve(),
    ],
    [
      'слова уведомлений',
      (spec: Awaited<ReturnType<typeof opened>>['spec']) => spec.notes(),
    ],
  ])('не приехал %s — спрошено, отказ доходит до каркаса', async (_, load) => {
    const { asked, spec } = await opened();

    await expect(load(spec)).rejects.toThrow(/нет/);
    await turn();

    expect(asked.map(([url]) => url)).toEqual([ENTRY]);
  });

  it('нет тега входа — не спрашивает', async () => {
    const { asked, spec } = await opened(null);

    await spec.notes().catch(() => {});
    await turn();

    expect(asked).toEqual([]);
  });
});

describe('openPage — worker «Нет связи»', () => {
  /** Открытая страница с этим `serviceWorker`; `seen` — что было по порядку. */
  const booted = async (container?: (seen: string[]) => unknown) => {
    const seen: string[] = [];
    const page = await opened();
    Object.assign(page.browser, {
      navigator:
        container === undefined
          ? {}
          : {
              get serviceWorker() {
                return container(seen);
              },
            },
    });
    page.client.boot = async () => {
      await turn();
      seen.push('boot');
    };
    await page.boot();
    await turn();
    return seen;
  };

  it('регистрируется после первого экрана, скрипт мимо HTTP-кэша', async () => {
    const calls: unknown[] = [];

    const seen = await booted((seen) => ({
      register: async (...args: unknown[]) => {
        seen.push('register');
        calls.push(args);
      },
    }));

    expect(seen).toEqual(['boot', 'register']);
    expect(calls).toEqual([
      ['/_sw.js', { scope: '/', updateViaCache: 'none' }],
    ]);
  });

  it.each([
    ['нет `serviceWorker`', undefined],
    [
      'отказ регистрации',
      () => ({ register: () => Promise.reject(new Error('нельзя')) }),
    ],
    [
      'бросок `register`',
      () => ({
        register: () => {
          throw new Error('нельзя');
        },
      }),
    ],
    [
      'бросок самого свойства',
      () => {
        throw new Error('частный режим');
      },
    ],
  ])('%s — страница работает', async (_, container) => {
    expect(await booted(container)).toEqual(['boot']);
  });
});

describe('smallest — пропуск не выдан', () => {
  it('403 на /_guest — слова и «Повторить», соединения нет', async () => {
    const { env, seen, drawn } = page();
    Object.assign(env.browser, {
      fetch: async (path: string, init: RequestInit) => {
        seen.push(`${init.method} ${path}`);
        return new Response(null, { status: 403 });
      },
    });

    await startClient(env);

    expect(drawn.map(({ tag, textContent }) => [tag, textContent])).toEqual([
      ['h1', 'Сейчас недоступно'],
      ['p', 'Попробуй позже'],
      ['button', 'Повторить'],
    ]);
    drawn[2]?.onclick?.();
    expect(seen.at(-1)).toBe('reload');
    expect(seen).not.toContain('socket');
    expect(seen[0]).toBe('POST /_guest');
  });
});
