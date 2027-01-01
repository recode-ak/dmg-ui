import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
} from 'dmg-ui/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import {
  type ClientMessage,
  PageClient,
  PageHost,
  PageWire,
  type ServerMessage,
} from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { RENEW_WAIT_MS } from '../src/client/page-client.const';
import { WATCH_LIMIT } from '../src/server/page-server.const';
import type { ClientEnd } from '../src/wire/page-wire.types';
import { ManualPageClock } from './manual-page-clock';

// Вклад на чужом экране обновляется сам (DISC-UI-106) — насквозь: профиль с
// разделом «Задачи» открыт, задачу того же человека меняет другая вкладка.
// Своих событий у экрана профиля нет.

type ClientMsg = v.InferOutput<typeof ClientMessage>;
type ServerMsg = v.InferOutput<typeof ServerMessage>;

const A = testUuid(1);
const B = testUuid(2);
const PROFILE = { screen: 'exampleUi/profile/profileSummary', params: {} };
const PLUG = 'exampleUi/todo/tasksSection';
const tmp = useTempDir('dmg-ui-page-plug-');

const world = () => {
  const bus = new AwaitingBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const tokens = new Map([
    ['tA', A],
    ['tB', B],
  ]);
  const host = new PageHost({
    app: ExamplePagesUiAppDef,
    server: new UiServer({
      app: ExamplePagesUiAppDef,
      set: ExampleUiSetDef,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    tokens: async (token) => tokens.get(token),
    callers: example.callers,
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger: context.logger,
    subjectToWire: exampleSubjectWire.toWire,
  });
  const wires: PageWire[] = [];
  const connect = async (token: string) => {
    const wire = new PageWire(host);
    wires.push(wire);
    const end = await wire.connect(token);
    if (!end.ok) throw new Error('ожидалось соединение');
    return { wire, end: end.value };
  };
  /** Шина доставила, провода тихи. */
  const settle = async () => {
    const size = () => wires.reduce((sum, w) => sum + w.messages.length, 0);
    let seen = -1;
    while (seen !== size()) {
      seen = size();
      await bus.delivered();
      for (const wire of wires) await wire.settled();
    }
  };
  return { host, bus, logger: context.logger, connect, settle };
};

type World = ReturnType<typeof world>;

/** Конец, придерживающий ответы на команды раздела. */
const holding = (end: ClientEnd) => {
  const commands = new Set<string>();
  let held: (() => unknown)[] | undefined;
  const wrapped: ClientEnd = {
    context: end.context,
    send: (message) => {
      if (message.kind === 'call' && message.call.uc === 'createTask') {
        commands.add(message.id);
      }
      end.send(message);
    },
    onMessage: (handler) =>
      end.onMessage((message) => {
        if (held === undefined || message.kind !== 'result') {
          return handler(message);
        }
        if (!commands.has(message.id)) return handler(message);
        held.push(() => handler(message));
        return Promise.resolve();
      }),
    onBreak: (handler) => end.onBreak(handler),
    close: () => end.close(),
  };
  return {
    end: wrapped,
    hold: () => {
      held = [];
    },
    release: () => {
      const queue = held ?? [];
      held = undefined;
      for (const reply of queue) reply();
    },
  };
};

const tab = async (w: World, token: string) => {
  const { wire, end: raw } = await w.connect(token);
  const commands = holding(raw);
  const { end } = commands;
  const clock = new ManualPageClock();
  let requests = 0;
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end,
    observer: new MemoryUiObserver(),
    clock,
    reviveSubject: exampleSubjectWire.revive,
    requestIds: () => {
      requests += 1;
      return `${token}-${requests}`;
    },
  });
  return { wire, end, client, clock, commands };
};

const sent = (wire: PageWire): ClientMsg[] =>
  wire.messages.map((text) => JSON.parse(text));

/** Подписки провода, которые клиент поставил и не снял: `экран` или `вклад`. */
const standing = (wire: PageWire): string[] => {
  const open = new Map<string, string>();
  for (const message of sent(wire)) {
    if (message.kind === 'watch') {
      open.set(message.watch, message.address.screen);
    } else if (message.kind === 'watch-plug') {
      open.set(message.watch, message.plug);
    } else if (message.kind === 'unwatch') open.delete(message.watch);
  }
  return [...open.values()].sort();
};

const creator = async (w: World, token: string) => {
  const t = await tab(w, token);
  await t.client.route('/');
  await w.settle();
  return async (title: string) => {
    await t.client.submit('main', 'create', { title });
    await w.settle();
  };
};

const profile = async (w: World) => {
  const t = await tab(w, 'tA');
  await t.client.openLink(PROFILE);
  await w.settle();
  const name = t.client.region('side').view === undefined ? 'main' : 'side';
  return { ...t, name, view: () => t.client.region(name).view } as const;
};

const Sections = v.object({
  sections: v.array(
    v.object({
      plug: v.string(),
      texts: v.object({ lines: v.optional(v.unknown()) }),
    }),
  ),
});
const lines = (data: unknown) =>
  v
    .parse(Sections, data)
    .sections.filter((s) => s.plug === 'tasksSection')
    .map((s) => s.texts.lines);

describe('Раздел профиля', () => {
  test('задача этого человека создана другой вкладкой — раздел свежий; чужая чтения не вызывает', async () => {
    const w = world();
    const p = await profile(w);
    const createA = await creator(w, 'tA');
    const createB = await creator(w, 'tB');
    expect(lines(p.view()?.data)).toEqual([]);

    // Раздела ещё нет, подписка уже есть: дело появится само.
    await createA('Хлеб');
    expect(lines(p.view()?.data)).toEqual([['Открытых задач: 1']]);
    const revision = p.view()?.revision;

    await createB('Чужая');
    expect(p.view()?.revision).toBe(revision);
    await createA('Молоко');
    expect(lines(p.view()?.data)).toEqual([['Открытых задач: 2']]);
    expect(standing(p.wire)).toEqual([PROFILE.screen, PLUG].sort());
  });

  test('область закрыта — подписок на сервере нет', async () => {
    const w = world();
    const p = await profile(w);
    if (p.name !== 'side') throw new Error('профиль ждали сбоку');

    p.client.close('side');
    await w.settle();

    expect(standing(p.wire)).toEqual([]);
  });

  test('обрыв и новое соединение — подписка экрана и вклада по одной, событие читается один раз', async () => {
    const w = world();
    const p = await profile(w);
    const createA = await creator(w, 'tA');

    p.end.close();
    await w.settle();
    await createA('Пока не было связи');
    const next = await w.connect('tA');
    await p.client.attach(next.end);
    await w.settle();

    expect(standing(next.wire)).toEqual([PROFILE.screen, PLUG].sort());
    expect(lines(p.view()?.data)).toEqual([['Открытых задач: 1']]);
    const before = p.view()?.revision ?? 0;
    await createA('После связи');
    expect(lines(p.view()?.data)).toEqual([['Открытых задач: 2']]);
    expect(p.view()?.revision).toBe(before + 1);
  });

  test('новые права на живой связи — после перечитывания подписок по одной', async () => {
    const w = world();
    const p = await profile(w);
    const createA = await creator(w, 'tA');
    const reads = p.view()?.revision ?? 0;

    await w.host.renew(A);
    await w.settle();

    expect(p.view()?.revision).toBeGreaterThan(reads);
    expect(standing(p.wire)).toEqual([PROFILE.screen, PLUG].sort());
    const before = p.view()?.revision ?? 0;
    await createA('Хлеб');
    expect(p.view()?.revision).toBe(before + 1);
  });

  test('сервер отказал в подписке вклада (предел) — экран с разделом показан, соединение живо', async () => {
    const w = world();
    const t = await tab(w, 'tA');
    // Все места, кроме одного, заняты: его берёт подписка экрана.
    for (let n = 1; n < WATCH_LIMIT; n += 1) {
      t.end.send({ kind: 'watch', watch: `x${n}`, address: PROFILE });
    }
    await t.client.openLink(PROFILE);
    await w.settle();
    const createA = await creator(w, 'tA');
    const name = t.client.region('side').view === undefined ? 'main' : 'side';
    const revision = t.client.region(name).view?.revision;

    await createA('Хлеб');

    // Подписки вклада у сервера нет — событие раздел не трогает.
    expect(t.client.region(name).view?.status).toBe('ready');
    expect(t.client.region(name).view?.revision).toBe(revision);
    await t.client.openLink({ ...PROFILE });
    await w.settle();
    expect(t.client.region(name).view?.status).toBe('ready');
  });
});

/** Дать вкладке и проводу отработать, пока ответ команды придержан. */
const turns = async () => {
  for (let turn = 0; turn < 200; turn += 1) await Bun.sleep(0);
};

describe('Экземпляр заменён посреди действия раздела', () => {
  test('права сменились, а действие не уложилось в срок — после закрытия подписок нет', async () => {
    const w = world();
    // Без задач раздела на экране нет — и действия в нём тоже.
    await (await creator(w, 'tA'))('Первая');
    const p = await profile(w);
    p.commands.hold();
    // Ключ запроса свой: первый по счёту уже потратила другая вкладка.
    const done = p.client.submit(
      p.name,
      'tasksSection.add',
      { title: 'Хлеб' },
      undefined,
      { requestId: 'add-1' },
    );
    await turns();
    const renewed = w.host.renew(A);
    await turns();
    p.clock.advance(RENEW_WAIT_MS + 1);
    await turns();
    p.commands.release();
    expect((await done).kind).toBe('stayed');
    await renewed;
    await w.settle();
    if (p.name !== 'side') throw new Error('профиль ждали сбоку');

    p.client.close('side');
    await w.settle();

    expect(standing(p.wire)).toEqual([]);
  });
});

describe('watch-plug — внешний вход сервера', () => {
  const raw = async (w: World) => {
    const pushed: ServerMsg[] = [];
    const link = await w.host.connect('tA', (text) => {
      pushed.push(JSON.parse(text));
    });
    if (!link.ok) throw new Error('ожидалось соединение');
    return {
      send: (message: unknown) => link.value.receive(JSON.stringify(message)),
      kinds: () => pushed.slice(1).map((m) => m.kind),
    };
  };
  const plugWatch = (watch: string, over: object = {}) => ({
    kind: 'watch-plug',
    watch,
    plug: PLUG,
    given: { userId: A },
    ...over,
  });
  const create = {
    kind: 'call',
    id: 'c1',
    call: {
      module: 'todo',
      uc: 'createTask',
      input: { title: 'Хлеб' },
      requestId: 'r-1',
    },
  };

  test('незнакомый вклад и given не по схеме — watch-refused, соединение живо, в логе нет данных', async () => {
    const w = world();
    const c = await raw(w);
    await c.send(plugWatch('w1', { plug: 'нет/такого/вклада' }));
    await c.send(plugWatch('w2', { given: { userId: 'чужое-слово' } }));
    await c.send(plugWatch('w3'));
    await c.send(create);
    await w.bus.delivered();

    expect(c.kinds()).toEqual([
      'watch-refused',
      'watch-refused',
      'signal',
      'result',
    ]);
    const log = JSON.stringify(w.logger.records);
    expect(log).not.toContain('нет/такого/вклада');
    expect(log).not.toContain('чужое-слово');
  });

  test('предел соединения — один на подписки экранов и вкладов', async () => {
    const c = await raw(world());
    const screen = { kind: 'watch', address: PROFILE };
    for (let n = 1; n < WATCH_LIMIT; n += 1) {
      await c.send({ ...screen, watch: `s${n}` });
    }
    await c.send(plugWatch('last'));
    expect(c.kinds()).toEqual([]);
    await c.send(plugWatch('over'));
    await c.send(plugWatch('last'));
    expect(c.kinds()).toEqual(['watch-refused', 'watch-refused']);
  });

  test('чужой given: факт события чужого человека доходит — как у адреса экрана', async () => {
    const w = world();
    const createB = await creator(w, 'tB');
    const c = await raw(w);
    await c.send(plugWatch('w1', { given: { userId: B } }));
    await createB('Чужая');
    expect(c.kinds()).toEqual(['signal']);
  });

  test('сообщение, которого сервер не знает, — refused без id, соединение живо', async () => {
    const w = world();
    const c = await raw(w);
    await c.send({ kind: 'watch-later', watch: 'w1', plug: PLUG, given: {} });
    await c.send({ kind: 'unwatch', watch: 'w1' });
    await c.send(create);
    await w.bus.delivered();
    expect(c.kinds()).toEqual(['refused', 'result']);
  });
});
