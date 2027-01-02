import { describe, expect, it } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import type { AppCodeLoaders } from 'dmg-ui';
import {
  type ModuleEntry,
  type PageClientSpec,
  type PageClock,
  PageWire,
} from 'dmg-ui/web-ui';
import { ManualPageClock, MemoryPageHistory } from 'dmg-ui/web-ui/testing';
import { exampleCodes } from '../../example-codes';
import { examplePagesRoutes } from '../../web/example-pages.routes';
import { ExamplePagesUiAppDef } from '../../web/example-pages.ui-app';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { exampleWorld, TOKEN_ANNA } from '../../web/testing/example-world';
import { StepPlace } from '../../web/view/step-place';
import { startClient } from '../smallest/start-client';
import { LinkPress, TRYING_MS } from './link-press';
import { RELEASE_WAIT_MS } from './page-release';
import {
  openPage,
  type PageEnv,
  RETURN_CHECK_MS,
  startPage,
} from './page-start';

const WORDS = { unavailable: 'Нет', later: 'Позже', retry: 'Ещё раз' };
const CODES = {} as AppCodeLoaders;
/** `RECONNECT.nowMs` пакета. */
const NOW_MS = 2_000;
const HELLO = JSON.stringify({
  kind: 'hello',
  context: {
    locale: 'ru-RU',
    timeZone: 'Asia/Almaty',
    delegate: false,
    readOnly: false,
  },
});

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

type Node = {
  tag: string;
  textContent: string;
  onclick?: () => void;
};

/** Сокет, который не открывается: `drop` — закрытие до `hello`. */
const deadSocket = () => {
  const socket = {
    sent: [] as string[],
    onclose: undefined as ((event: { code: number }) => void) | undefined,
    onmessage: undefined as ((event: { data: string }) => void) | undefined,
    send: (data: string) => {
      socket.sent.push(data);
    },
    close: () => {},
    drop: () => socket.onclose?.({ code: 1006 }),
    hello: () => socket.onmessage?.({ data: HELLO }),
    frame: (message: object) =>
      socket.onmessage?.({ data: JSON.stringify(message) }),
  };
  return socket;
};

/** Слушатели окна по очереди; `stopImmediatePropagation` обрывает очередь. */
const windowListeners = () => {
  const all = new Map<string, ((event: unknown) => void)[]>();
  return {
    add: (type: string, listener: (event: unknown) => void) => {
      all.set(type, [...(all.get(type) ?? []), listener]);
    },
    get: (type: string) => (event: object) => {
      let stopped = false;
      const full = {
        preventDefault: () => {},
        stopImmediatePropagation: () => {
          stopped = true;
        },
        ...event,
      };
      for (const listener of all.get(type) ?? []) {
        if (stopped) break;
        listener(full);
      }
    },
  };
};

const page = () => {
  const seen: string[] = [];
  const drawn: Node[] = [];
  const sockets: ReturnType<typeof deadSocket>[] = [];
  const listeners = windowListeners();
  const env: PageEnv = {
    browser: {
      addEventListener: listeners.add,
      document: {
        visibilityState: 'visible',
        // Корень и мета — теме: она показывает себя и без скрипта.
        documentElement: { style: {} },
        querySelectorAll: () => [],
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

    listeners.get('pagehide')({});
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
    listeners.get('pagehide')({});
    await done;
  });
});

/** Страница после обрыва: соединилась, потеряла сервер, паузы — на часах теста. */
const offline = async () => {
  const rig = page();
  const clock = new ManualPageClock();
  const env: PageEnv = { ...rig.env, clock };
  let link: LinkPress | undefined;
  let lost = 0;
  const done = startPage(env, {
    words: WORDS,
    load: async () => CODES,
    ready: async (end, _codes, reconnector, given) => {
      link = given;
      reconnector.follow(end, () => {});
    },
    lost: () => {
      lost += 1;
    },
  });
  await turn();
  rig.sockets[0]?.hello();
  await done;
  rig.sockets[0]?.drop();
  await turn();
  if (link === undefined) throw new Error('ready не звали');
  const fail = async () => {
    rig.sockets.at(-1)?.drop();
    await turn();
  };
  return {
    ...rig,
    clock,
    link,
    fail,
    lost: () => lost,
    state: () => link?.state.get(),
  };
};

/** Нажатое: кнопка или ссылка; `shown` — внутри вида раздела, `off` — погашена. */
const target = (kind: 'button' | 'link', shown = false, off = false) => {
  const node = {
    tagName: kind === 'link' ? 'A' : 'BUTTON',
    matches: (selector: string) =>
      off && selector === 'button[aria-disabled="true"]',
    closest: (selector: string): unknown => {
      if (selector === '.app-shown') return shown ? {} : null;
      if (kind === 'link') return selector.includes('a') ? node : null;
      return selector.includes('button') ? node : null;
    },
  };
  return node;
};

const click = (on: unknown, detail = 1) => ({ target: on, detail });

describe('startPage — нажатие и возврат сети', () => {
  it.each([
    ['кнопке', target('button'), 'trying'],
    ['ссылке', target('link'), 'trying'],
    ['пустому месту', { closest: () => null }, 'quiet'],
  ] as const)('щелчок по %s — %s', async (_, node, state) => {
    const rig = await offline();

    rig.listeners.get('click')(click(node));

    expect(rig.state()).toBe(state);
  });

  it('лишний щелчок, погашенный guardPresses, не считается', async () => {
    const rig = await offline();

    rig.listeners.get('click')(click(target('button'), 2));

    expect(rig.state()).toBe('quiet');
  });

  it.each([
    ['погашенное действие в виде раздела', true, true, 'unsent'],
    ['живая кнопка в виде раздела', true, false, 'quiet'],
    ['погашенная кнопка каркаса', false, true, 'quiet'],
  ] as const)('%s — после возврата %s', async (_, shown, off, after) => {
    const rig = await offline();

    rig.listeners.get('click')(click(target('button', shown, off)));
    rig.link.linked();

    expect(rig.state()).toBe(after);
  });

  it.each([
    ['online', 'online'],
    ['возврат на вкладку', 'visibilitychange'],
  ])('%s — попытка, не дожидаясь паузы; слов нет', async (_, type) => {
    const rig = await offline();
    // До пятой ступени: пауза от 4 с, есть что сокращать (разброс настоящий).
    for (const step of [500, 1_000, 2_000, 4_000]) {
      rig.clock.advance(step);
      await turn();
      await rig.fail();
    }
    const before = rig.sockets.length;

    rig.listeners.get(type)({});
    // Без `now()` следующая попытка — не раньше чем через 4 с.
    rig.clock.advance(RETURN_CHECK_MS);
    rig.clock.advance(NOW_MS);
    await turn();

    expect(rig.sockets).toHaveLength(before + 1);
    expect(rig.state()).toBe('quiet');
  });

  it('вкладка скрывается — попытки нет', async () => {
    const rig = await offline();
    // До пятой ступени, как выше: попытке от `now()` есть что сокращать.
    for (const step of [500, 1_000, 2_000, 4_000]) {
      rig.clock.advance(step);
      await turn();
      await rig.fail();
    }
    Object.assign(rig.env.browser.document, { visibilityState: 'hidden' });
    const before = rig.sockets.length;

    rig.listeners.get('visibilitychange')({});
    rig.clock.advance(NOW_MS);
    await turn();

    expect(rig.sockets).toHaveLength(before);
  });

  it('неудача попытки — и lost, и слова «не вышло»', async () => {
    const rig = await offline();
    rig.listeners.get('click')(click(target('link')));
    rig.clock.advance(500);
    await turn();

    await rig.fail();
    rig.clock.advance(TRYING_MS);

    expect(rig.lost()).toBe(1);
    expect(rig.state()).toBe('failed');
  });
});

/** Страница на живом соединении, часы теста. */
const online = async () => {
  const rig = page();
  const clock = new ManualPageClock();
  const env: PageEnv = { ...rig.env, clock };
  let link: LinkPress | undefined;
  const done = startPage(env, {
    words: WORDS,
    load: async () => CODES,
    ready: async (end, _codes, reconnector, given) => {
      link = given;
      reconnector.follow(end, () => {});
    },
  });
  await turn();
  rig.sockets[0]?.hello();
  await done;
  if (link === undefined) throw new Error('ready не звали');
  return { ...rig, clock, link };
};

/** Действие вида: погашено ли — решает перерисовка после щелчка. */
const redrawn = (shown = true) => {
  const look = { off: false };
  const node = target('button', shown);
  node.matches = (selector: string) =>
    look.off && selector === 'button[aria-disabled="true"]';
  return { node, look };
};

// Щелчок, которым обнаружен тихий обрыв (D-UI-265): в миг щелчка кнопка ещё
// живая, а нажатие всё равно не уйдёт.
describe('startPage — щелчок, которым обнаружен обрыв', () => {
  it.each([
    ['погасла после перерисовки — это было действие', true, 'unsent'],
    ['осталась живой — переход или пустое нажатие', false, 'quiet'],
  ] as const)('кнопка %s: после возврата %s', async (_, off, after) => {
    const rig = await online();
    const button = redrawn();
    rig.clock.sleep(120_000);

    rig.listeners.get('click')(click(button.node));
    expect(rig.link.state.get()).toBe('trying');
    button.look.off = off;
    rig.clock.advance(0);
    rig.link.linked();

    expect(rig.link.state.get()).toBe(after);
  });

  it('погасшая кнопка каркаса вне вида — не действие', async () => {
    const rig = await online();
    const button = redrawn(false);
    rig.clock.sleep(120_000);

    rig.listeners.get('click')(click(button.node));
    button.look.off = true;
    rig.clock.advance(0);
    rig.link.linked();

    expect(rig.link.state.get()).toBe('quiet');
  });

  it('связь жива, а кнопка погасла на время отправки — не действие без связи', async () => {
    const rig = await online();
    const button = redrawn();

    rig.listeners.get('click')(click(button.node));
    button.look.off = true;
    rig.clock.advance(0);
    rig.link.linked();

    expect(rig.link.state.get()).toBe('quiet');
  });
});

// Возврат на вкладку живого соединения: проверка — через короткий срок, чтобы
// кадры, накопленные за заморозку, дошли раньше неё (D-UI-265).
describe('startPage — возврат после сна', () => {
  const asleep = async () => {
    const rig = await online();
    rig.clock.sleep(120_000);
    return rig;
  };

  it('кадр дошёл в этот срок — соединение то же, ушёл ping', async () => {
    const rig = await asleep();

    rig.listeners.get('visibilitychange')({});
    rig.clock.advance(RETURN_CHECK_MS - 1);
    rig.sockets[0]?.frame({ kind: 'pong' });
    rig.clock.advance(1);
    await turn();

    expect(rig.sockets).toHaveLength(1);
    expect(rig.sockets[0]?.sent).toEqual([JSON.stringify({ kind: 'ping' })]);
  });

  it.each(['visibilitychange', 'online'])(
    '%s, кадра нет — по сроку новое соединение',
    async (type) => {
      const rig = await asleep();

      rig.listeners.get(type)({});
      rig.clock.advance(RETURN_CHECK_MS - 1);
      await turn();
      expect(rig.sockets).toHaveLength(1);

      rig.clock.advance(1);
      await turn();
      expect(rig.sockets).toHaveLength(2);
    },
  );

  it('несколько событий подряд — одна назначенная проверка', async () => {
    const rig = await asleep();
    const before = rig.clock.pending().length;

    rig.listeners.get('visibilitychange')({});
    rig.listeners.get('online')({});
    rig.listeners.get('visibilitychange')({});

    expect(rig.clock.pending()).toHaveLength(before + 1);
  });

  it('следующий возврат назначает проверку снова', async () => {
    const rig = await online();
    rig.listeners.get('online')({});
    rig.clock.advance(RETURN_CHECK_MS);
    rig.clock.sleep(120_000);

    rig.listeners.get('online')({});
    rig.clock.advance(RETURN_CHECK_MS);
    await turn();

    expect(rig.sockets).toHaveLength(2);
  });

  it('щелчок внутри срока — обрыв сразу, проверка по сроку ничего не ломает', async () => {
    const rig = await asleep();
    rig.listeners.get('visibilitychange')({});

    rig.listeners.get('click')(click(target('link')));
    rig.clock.advance(0);
    await turn();
    expect(rig.sockets).toHaveLength(2);

    rig.clock.advance(RETURN_CHECK_MS);
    await turn();
    expect(rig.sockets).toHaveLength(2);
  });

  it('страница ушла раньше срока — ничего не происходит', async () => {
    const rig = await asleep();
    rig.listeners.get('visibilitychange')({});

    rig.listeners.get('pagehide')({});

    expect(rig.clock.pending()).toEqual([]);
  });
});

const tmp = useTempDir('page-start-');

const ENTRY = 'http://example.test/_app-1a2b.js';

/** Открытая страница на настоящем клиенте; `asked` — запросы к серверу. */
const opened = async (
  tag: { src: string } | null = { src: ENTRY },
  revive = exampleSubjectWire.revive,
  clock?: PageClock,
  notFound?: PageClientSpec['notFound'],
) => {
  const base = page();
  const { seen, listeners } = base;
  const env: PageEnv = clock === undefined ? base.env : { ...base.env, clock };
  /** Вызовы UC по соединениям, по порядку их открытия. */
  const calls: string[][] = [];
  /** Задержанные вызовы: пока задержаны, сервер их не получил. */
  let held: (() => void)[] | undefined;
  const asked: [string, RequestInit | undefined][] = [];
  let markup: { src: string } | null = tag;
  let status = 404;
  Object.assign(env.browser, {
    document: {
      ...env.browser.document,
      querySelector: () => markup ?? null,
    },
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
  const wires: PageWire[] = [];
  /**
   * Ждёт ответы на отправленное: один `turn` их не обещает — под нагрузкой
   * чтение ещё висит, и следующее копится долгом вместо отправки.
   */
  const settled = async () => {
    await Promise.all(wires.map((wire) => wire.settled()));
    await turn();
  };
  const connect = async () => {
    const pageWire = new PageWire(world.host);
    wires.push(pageWire);
    const connected = await pageWire.connect(TOKEN_ANNA);
    if (!connected.ok) throw new Error('нет соединения');
    const wire = connected.value;
    const send = wire.send.bind(wire);
    const sent: string[] = [];
    calls.push(sent);
    wire.send = (message) => {
      if (message.kind !== 'call') return send(message);
      sent.push(message.call.uc);
      if (held === undefined) return send(message);
      held.push(() => send(message));
    };
    return wire;
  };
  const end = await connect();
  const failing: ModuleEntry<HTMLElement>[] = [
    {
      passport: { name: 'todo' } as ModuleEntry<HTMLElement>['passport'],
      load: () => Promise.reject(new Error('нет куска')),
    },
  ];
  const pressed = new LinkPress({
    now: () => true,
    clock: new ManualPageClock(),
  });
  const { client, shell, boot, link } = openPage(env, {
    link: pressed,
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    placements: [],
    end,
    history: new MemoryPageHistory(),
    stepPlace: StepPlace.key,
    reviveSubject: revive,
    ...(notFound === undefined ? {} : { notFound }),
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
  // Что клиент зовёт при сбое.
  const { faults } = (
    client as unknown as {
      spec: { faults(fault: { error: unknown }): void };
    }
  ).spec;
  return {
    asked,
    seen,
    fault: (error: unknown) => faults({ error }),
    client,
    link,
    pressed,
    boot,
    listeners,
    calls,
    settled,
    hold: () => {
      held = [];
    },
    release: async () => {
      const waiting = held ?? [];
      held = undefined;
      for (const sent of waiting) sent();
      await settled();
    },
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

describe('startPage — нажатие до первого соединения', () => {
  it('соединились — «пробуем» снято, и напоминать не о чем', async () => {
    const { env, sockets, listeners } = page();
    const clock = new ManualPageClock();
    let link: LinkPress | undefined;
    const done = startPage(
      { ...env, clock },
      {
        words: WORDS,
        load: async () => CODES,
        ready: async (_end, _codes, _reconnector, given) => {
          link = given;
        },
      },
    );
    await turn();
    listeners.get('click')(click(target('button', true, true)));

    sockets[0]?.hello();
    await done;

    expect(link?.state.get()).toBe('quiet');
    listeners.get('pagehide')({});
  });
});

// Возврат на вкладку и в окно: показанные экраны перечитываются — тем же
// сроком, что проверка связи, и одним таймером на оба события.
describe('openPage — незнакомый адрес', () => {
  it('`notFound` приложения доходит до клиента', async () => {
    const rig = await opened(undefined, undefined, undefined, {
      entry: 'menu',
    });

    await rig.client.route('/нет');
    await rig.settled();

    expect(rig.client.url()).toBe('/menu');
    expect(rig.client.region('main').note).toBeUndefined();
  });
});

describe('openPage — перечитывание по возврату', () => {
  /** Открытая страница со списком в `main`; первое чтение уже прошло. */
  const shown = async () => {
    const clock = new ManualPageClock();
    const rig = await opened(undefined, undefined, clock);
    await rig.client.route('/');
    const due = async () => {
      clock.advance(RETURN_CHECK_MS);
      await rig.settled();
    };
    const fire = (type: string) => rig.listeners.get(type)({});
    const hide = (state: 'hidden' | 'visible') =>
      Object.assign(rig.browser.document, { visibilityState: state });
    /** Чтений после первого по соединениям. */
    const reads = () =>
      rig.calls.map((sent, i) => sent.length - (i === 0 ? 1 : 0));
    return { ...rig, clock, due, fire, hide, reads };
  };

  it('события подряд — одно чтение по сроку; следующий возврат — ещё одно', async () => {
    const { clock, due, fire, reads } = await shown();

    for (const type of ['visibilitychange', 'online', 'focus']) fire(type);
    fire('visibilitychange');
    clock.advance(RETURN_CHECK_MS - 1);
    await turn();
    expect(reads()).toEqual([0]);
    clock.advance(1);
    await turn();
    expect(reads()).toEqual([1]);

    fire('visibilitychange');
    await due();
    expect(reads()).toEqual([2]);
  });

  it('`visibilitychange`, через 100 мс `focus` — таймер один, чтение одно', async () => {
    const { clock, due, fire, reads } = await shown();

    fire('visibilitychange');
    clock.advance(100);
    fire('focus');
    clock.advance(RETURN_CHECK_MS - 100);
    await turn();
    await due();

    expect(reads()).toEqual([1]);
  });

  it('скрытая вкладка не читает', async () => {
    const { due, fire, hide, reads } = await shown();
    hide('hidden');

    fire('visibilitychange');
    fire('focus');
    await due();

    expect(reads()).toEqual([0]);
  });

  it('один `focus` при видимой вкладке — одно чтение', async () => {
    const { due, fire, reads } = await shown();

    fire('focus');
    await due();

    expect(reads()).toEqual([1]);
  });

  it('пять `focus` за одно висящее чтение — всего два', async () => {
    const { due, fire, hold, release, reads } = await shown();
    hold();

    for (let turns = 0; turns < 5; turns += 1) {
      fire('focus');
      await due();
    }
    await release();

    expect(reads()).toEqual([2]);
  });

  it('`online` сам по себе не читает', async () => {
    const { due, fire, reads } = await shown();

    fire('online');
    await due();

    expect(reads()).toEqual([0]);
  });

  it('страница ушла раньше срока — не читает', async () => {
    const { due, fire, reads } = await shown();

    fire('focus');
    fire('pagehide');
    await due();

    expect(reads()).toEqual([0]);
  });

  it('обрыв раньше срока — по новому соединению одно чтение', async () => {
    const { due, fire, drop, back, reads } = await shown();

    fire('visibilitychange');
    await drop();
    await due();
    await back();

    expect(reads()).toEqual([0, 1]);
  });

  it('обрыв сразу после чтения — по новому соединению одно чтение', async () => {
    const { due, fire, hold, release, drop, back, reads } = await shown();
    hold();
    fire('visibilitychange');
    await due();
    await drop();
    await release();

    await back();

    expect(reads()).toEqual([1, 1]);
  });
});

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

  it('возврат после обрыва сообщён нажатиям: действие — unsent', async () => {
    const { link, pressed, drop, back } = await opened();
    pressed.press(true);

    await drop();
    expect(link.get()).toBe('trying');
    await back();

    expect(link.get()).toBe('unsent');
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

describe('openPage — заголовок вкладки', () => {
  it('после первого экрана — label экрана и название приложения', async () => {
    const { browser, boot } = await opened();
    const document = browser.document as { title: string };
    Object.assign(document, { title: 'Приложение' });
    Object.assign(browser, { navigator: {} });

    await boot();
    await turn();

    expect(document.title).toMatch(/^.+ — Приложение$/);
  });
});

describe('openPage — worker «Нет связи»', () => {
  /** Открытая страница с этим `serviceWorker`; `seen` — что было по порядку. */
  const booted = async (
    container?: (seen: string[]) => unknown,
    /** Сервер отдаёт установку: в разметке есть ссылка на манифест. */
    installed = true,
  ) => {
    const seen: string[] = [];
    const page = await opened();
    Object.assign(page.browser, {
      document: {
        ...page.browser.document,
        querySelector: (selector: string) =>
          installed && selector === 'link[rel="manifest"]' ? {} : null,
      },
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

  it('сервер без установки: `/_sw.js` не просят — его там нет', async () => {
    const seen = await booted(
      (seen) => ({ register: async () => void seen.push('register') }),
      false,
    );

    expect(seen).toEqual(['boot']);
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

describe('openPage — обрыв в консоли своей строкой', () => {
  const lines = (seen: readonly string[]) =>
    seen.filter((line) => line !== 'socket');

  it('обрыв посреди действия — одна строка с причиной', async () => {
    const { client, boot, browser, seen, drop } = await opened();
    Object.assign(browser, { navigator: {} });
    await boot();
    await turn();

    const before = lines(seen).length;

    const sending = client.submit('main', 'create', { title: 'Хлеб' });
    await drop();
    await sending;
    await turn();

    expect(lines(seen).slice(before)).toEqual([
      expect.stringMatching(/^Связь прервалась: (PageSocketEnd|WirePorts): /),
    ]);
  });

  it.each(['PageSocketEnd: сервер молчит', 'WirePorts: соединение заменено'])(
    'без связи «%s» — с причиной',
    async (message) => {
      const { seen, drop, fault } = await opened();
      await drop();

      fault(new Error(message));

      expect(lines(seen)).toEqual([`Связь прервалась: ${message}`]);
    },
  );

  it('чужая ошибка без связи — без её текста', async () => {
    const { seen, drop, fault } = await opened();
    await drop();

    fault(new Error('Задача «Купить молоко» не разобрана'));
    fault('PageSocketEnd: не ошибка, а строка');

    expect(lines(seen)).toEqual(['Сбой страницы', 'Сбой страницы']);
  });

  it('вызов не по схеме при живой связи — «Сбой страницы»', async () => {
    const { seen, fault } = await opened();

    fault(new Error('WirePorts: вызов createTask не по схеме провода'));

    expect(lines(seen)).toEqual(['Сбой страницы']);
  });

  it('сбой из конструктора клиента записан', async () => {
    const { seen } = await opened(undefined, () => {
      throw new Error('не восстановить');
    });

    expect(lines(seen)).toEqual(['Сбой страницы']);
  });
});
