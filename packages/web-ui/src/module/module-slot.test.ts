import { describe, expect, test } from 'bun:test';
import { ManualPageClock } from '../../testing';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import type {
  ModuleCode,
  ModuleEntry,
  ModuleGiven,
  ModuleHost,
  ModuleSlotGiven,
  Shown,
  SlotState,
} from './module.types';
import { ModuleSlot, type ModuleSlotSpec } from './module-slot';

/** Узел места в тесте: простой объект, DOM не нужен. */
type Node = { readonly id: number; open: boolean };

const given = (href: string): ModuleSlotGiven => ({
  app: {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    theme: 'light',
    link: 'online',
    readOnly: false,
  },
  at: { kind: 'page', region: 'main', href },
});

/** То же данное без связи или после конца входа. */
const unlinked = (
  href: string,
  link: 'offline' | 'signed-out' = 'offline',
): ModuleSlotGiven => ({
  ...given(href),
  app: { ...given(href).app, link },
});

/** То же данное, каким его видит модуль, ничего не сохранивший. */
const seen = (href: string): ModuleGiven => ({ ...given(href), kept: {} });

/** Модуль-подставка: журнал вызовов в общий список, бросок по просьбе. */
class FakeModule {
  readonly loads: number[] = [];
  readonly hosts: ModuleHost[] = [];
  readonly updates: ModuleGiven[] = [];
  removes = 0;
  contract = 1;
  /** Зовётся из середины `show` — до того, как место узнало `update`. */
  during: (() => void) | undefined;
  throws: 'show' | 'update' | 'remove' | undefined;
  rejects: 'remove' | undefined;
  ready: Promise<void> | undefined;
  private gates: PromiseWithResolvers<ModuleCode<Node>>[] = [];
  private made: ModuleEntry<Node> | undefined;

  constructor(
    readonly name: string,
    private readonly log: string[],
  ) {}

  /** Вход — один на модуль, как у приложения. */
  get entry(): ModuleEntry<Node> {
    this.made ??= {
      passport: {
        contract: 1,
        name: this.name,
        label: this.name,
        routes: [],
        menu: [],
      },
      load: (attempt) => {
        this.loads.push(attempt);
        this.log.push(`load ${this.name}`);
        const gate = Promise.withResolvers<ModuleCode<Node>>();
        this.gates.push(gate);
        return gate.promise;
      },
    };
    return this.made;
  }

  /** Код загрузки номер `index` приехал. */
  async arrive(index = this.gates.length - 1): Promise<void> {
    this.gates[index]?.resolve(this.code());
    await turns();
  }

  async refuse(index = this.gates.length - 1): Promise<void> {
    this.gates[index]?.reject(new Error(`код ${this.name} не приехал`));
    await turns();
  }

  private code(): ModuleCode<Node> {
    return {
      contract: this.contract,
      show: (node, first, host): Shown => {
        if (this.throws === 'show') throw new Error('бросок показа');
        this.log.push(`show ${this.name} ${node.id}`);
        this.hosts.push(host);
        this.updates.push(first);
        this.during?.();
        return {
          update: (next) => {
            if (this.throws === 'update') throw new Error('бросок update');
            this.updates.push(next);
          },
          remove: () => {
            this.removes += 1;
            this.log.push(`remove ${this.name}`);
            if (this.throws === 'remove') throw new Error('бросок remove');
            if (this.rejects === 'remove') {
              return Promise.reject(new Error('отказ remove'));
            }
          },
          ...(this.ready === undefined ? {} : { ready: this.ready }),
        };
      },
    };
  }
}

const turns = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const setup = (drafts?: ModuleSlotSpec['drafts']) => {
  const log: string[] = [];
  const nodes: Node[] = [];
  const clock = new ManualPageClock();
  const faults: [string, string][] = [];
  const went: string[] = [];
  const slot = new ModuleSlot<Node>(
    {
      open: () => {
        const node = { id: nodes.length + 1, open: true };
        nodes.push(node);
        log.push(`open ${node.id}`);
        return node;
      },
      close: (node) => {
        node.open = false;
        log.push(`close ${node.id}`);
      },
    },
    {
      clock,
      limitMs: 10_000,
      go: (href) => went.push(href),
      faults: (module, error) =>
        faults.push([module, (error as Error).message]),
      ...(drafts === undefined ? {} : { drafts }),
    },
  );
  const todo = new FakeModule('todo', log);
  const users = new FakeModule('users', log);
  return { slot, todo, users, log, nodes, clock, faults, went };
};

const shown = async (t: ReturnType<typeof setup>) => {
  t.slot.put(t.todo.entry, given('/'));
  await t.todo.arrive();
  return t;
};

const failed = (
  reason: 'unavailable' | 'outdated' | 'crashed' | 'slow',
  module = 'todo',
): SlotState => ({ status: 'failed', module, reason });

describe('ModuleSlot', () => {
  test('put грузит и показывает; второй put того же модуля — update, узел тот же', async () => {
    const t = setup();
    const states: string[] = [];
    t.slot.subscribe((state) => states.push(state.status));

    t.slot.put(t.todo.entry, given('/'));
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    await t.todo.arrive();
    t.slot.put(t.todo.entry, given('/assigned'));

    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(states).toEqual(['empty', 'loading', 'shown']);
    expect(t.todo.loads).toEqual([0]);
    expect(t.nodes).toHaveLength(1);
    expect(t.todo.updates).toEqual([seen('/'), seen('/assigned')]);
  });

  test('put во время загрузки: показ получает последнее данное', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.slot.put(t.todo.entry, given('/assigned'));
    await t.todo.arrive();

    expect(t.todo.loads).toEqual([0]);
    expect(t.todo.updates).toEqual([seen('/assigned')]);
  });

  test('host.go уходит в go места, id у каждого показа свой', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.go('/menu');
    t.slot.put(t.users.entry, given('/users'));
    await t.users.arrive();

    expect(t.went).toEqual(['/menu']);
    expect(t.todo.hosts[0]?.id).not.toBe(t.users.hosts[0]?.id);
  });

  test('другой модуль: прежний узел снят до загрузки нового, remove позван один раз', async () => {
    const t = await shown(setup());
    t.log.length = 0;

    t.slot.put(t.users.entry, given('/users'));

    expect(t.log).toEqual(['close 1', 'load users']);
    await t.users.arrive();
    t.slot.clear();
    await turns();
    expect(t.todo.removes).toBe(1);
    expect(t.slot.get()).toEqual({ status: 'empty' });
  });

  test('опоздавшая загрузка прежнего модуля не показывается', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.slot.put(t.users.entry, given('/users'));
    await t.todo.arrive();

    expect(t.nodes).toHaveLength(0);
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'users' });
    await t.users.arrive();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'users' });
  });

  test('10 с прошло, а код не приехал — slow; приехал позже — показан', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(9_999);
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    t.clock.advance(1);

    expect(t.slot.get()).toEqual(failed('slow'));
    expect(t.faults).toHaveLength(1);
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
  });

  test('ready не наступил за 10 с от начала — crashed, узел снят', async () => {
    const t = setup();
    t.todo.ready = new Promise(() => {});
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(6_000);
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    t.clock.advance(4_000);
    await turns();

    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes[0]?.open).toBe(false);
    expect(t.todo.removes).toBe(1);
    expect(t.clock.pending()).toEqual([]);
  });

  test('«Повторить» после ready не в срок показывает модуль заново', async () => {
    const t = setup();
    t.todo.ready = new Promise(() => {});
    await shown(t);
    t.clock.advance(10_000);
    t.todo.ready = undefined;

    t.slot.retry();
    await t.todo.arrive();

    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.todo.hosts).toHaveLength(2);
  });

  test('ready наступил — shown, срок снят; ready отклонён — crashed', async () => {
    const t = setup();
    const gate = Promise.withResolvers<void>();
    t.todo.ready = gate.promise;
    await shown(t);
    gate.resolve();
    await turns();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.clock.pending()).toEqual([]);

    const broken = Promise.withResolvers<void>();
    t.users.ready = broken.promise;
    t.slot.put(t.users.entry, given('/users'));
    await t.users.arrive();
    broken.reject(new Error('рамка молчит'));
    await turns();
    expect(t.slot.get()).toEqual(failed('crashed', 'users'));
  });

  test('load отклонён или бросил — unavailable; незнакомый contract — outdated', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    await t.todo.refuse();
    expect(t.slot.get()).toEqual(failed('unavailable'));
    expect(t.faults).toEqual([['todo', 'код todo не приехал']]);

    t.users.contract = 2;
    t.slot.put(t.users.entry, given('/users'));
    await t.users.arrive();
    expect(t.slot.get()).toEqual(failed('outdated', 'users'));
    expect(t.nodes).toHaveLength(0);

    t.slot.put(
      {
        ...t.todo.entry,
        load: () => {
          throw new Error('бросок load');
        },
      },
      given('/'),
    );
    await turns();
    expect(t.slot.get()).toEqual(failed('unavailable'));
    expect(t.clock.pending()).toEqual([]);
  });

  test('бросок в show — crashed, узел снят, ошибка в faults', async () => {
    const t = setup();
    t.todo.throws = 'show';
    await shown(t);

    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes[0]?.open).toBe(false);
    expect(t.faults).toEqual([['todo', 'бросок показа']]);
  });

  test('бросок в update — crashed, узел снят, ошибка в faults', async () => {
    const t = await shown(setup());
    t.todo.throws = 'update';
    t.slot.put(t.todo.entry, given('/assigned'));
    await turns();

    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes[0]?.open).toBe(false);
    expect(t.todo.removes).toBe(1);
    expect(t.faults).toEqual([['todo', 'бросок update']]);
  });

  test('host.failed — crashed, узел снят, ошибка в faults', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.failed(new Error('я сломался'));
    await turns();

    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes[0]?.open).toBe(false);
    expect(t.todo.removes).toBe(1);
    expect(t.faults).toEqual([['todo', 'я сломался']]);
  });

  test('retry после crashed зовёт load(1); host.failed от снятого показа не действует', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.failed(new Error('я сломался'));
    t.slot.retry();
    await t.todo.arrive();
    t.todo.hosts[0]?.failed(new Error('поздно'));

    expect(t.todo.loads).toEqual([0, 1]);
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.faults).toHaveLength(1);
  });

  test('новое данное после crashed — показ заново следующей попыткой', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.failed(new Error('сломался'));

    t.slot.put(t.todo.entry, given('/assigned'));

    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    expect(t.todo.loads).toEqual([0, 1]);
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.todo.updates.at(-1)).toEqual(seen('/assigned'));
  });

  test('новое данное после unavailable и outdated — отказ остаётся, загрузки нет', async () => {
    const unavailable = setup();
    unavailable.slot.put(unavailable.todo.entry, given('/'));
    await unavailable.todo.refuse();
    const outdated = setup();
    outdated.todo.contract = 2;
    outdated.slot.put(outdated.todo.entry, given('/'));
    await outdated.todo.arrive();

    for (const [t, reason] of [
      [unavailable, 'unavailable'],
      [outdated, 'outdated'],
    ] as const) {
      t.slot.put(t.todo.entry, given('/assigned'));

      expect(t.slot.get()).toEqual(failed(reason));
      expect(t.todo.loads).toEqual([0]);
    }
  });

  test('retry вне failed — без действия; опоздавший код после crashed не показывается', async () => {
    const t = setup();
    t.slot.retry();
    t.slot.put(t.todo.entry, given('/'));
    t.slot.retry();
    expect(t.todo.loads).toEqual([0]);

    t.clock.advance(10_000);
    t.slot.retry();
    await t.todo.arrive(0);
    t.todo.hosts[0]?.failed(new Error('я сломался'));
    await t.todo.arrive(0);

    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes).toHaveLength(1);
  });

  test('slow: «Повторить» ждёт дальше без второго load; код приехал — показан', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(10_000);

    t.slot.retry();

    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    expect(t.todo.loads).toEqual([0]);
    expect(t.clock.pending()).toEqual([10_000]);
    t.clock.advance(10_000);
    expect(t.slot.get()).toEqual(failed('slow'));
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
  });

  test('код приехал после срока, ready завис — по новому сроку crashed', async () => {
    const t = setup();
    t.todo.ready = new Promise(() => {});
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(10_000);
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });

    t.clock.advance(10_000);

    expect(t.slot.get()).toEqual(failed('crashed'));
  });

  test('slow: отказ load после срока — unavailable', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(10_000);

    await t.todo.refuse();

    expect(t.slot.get()).toEqual(failed('unavailable'));
  });

  test('slow → «Повторить» → отказ load — unavailable', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.clock.advance(10_000);
    t.slot.retry();

    await t.todo.refuse();

    expect(t.slot.get()).toEqual(failed('unavailable'));
    expect(t.clock.pending()).toEqual([]);
  });

  test('опоздавший отказ прежней попытки не роняет новую', async () => {
    const person = 'anna';
    const drafts = { store: new PageMemoryDrafts(), owner: () => person };
    const t = setup(drafts);
    t.slot.put(t.todo.entry, given('/'));
    t.todo.contract = 2;
    await t.todo.arrive(0);
    t.todo.contract = 1;
    t.slot.retry();
    await t.todo.refuse(0);

    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
  });

  for (const how of ['throws', 'rejects'] as const) {
    test(`remove ${how === 'throws' ? 'бросил' : 'отклонён'} — в faults, новый модуль показан`, async () => {
      const t = await shown(setup());
      t.todo[how] = 'remove';
      t.slot.put(t.users.entry, given('/users'));
      await t.users.arrive();

      expect(t.slot.get()).toEqual({ status: 'shown', module: 'users' });
      expect(t.faults).toHaveLength(1);
      expect(t.faults[0]?.[0]).toBe('todo');
    });
  }

  test('данное, пришедшее во время show, доходит update после него', () =>
    lateGiven(undefined));

  test('бросок такого update — crashed', () => lateGiven('update'));

  test.each([
    ['undefined', undefined],
    ['не объект', 'модуль'],
    ['null', null],
  ])('load вернул %s — outdated', async (_name, code) => {
    const t = setup();
    const entry = {
      ...t.todo.entry,
      load: () => Promise.resolve(code as unknown as ModuleCode<Node>),
    };

    t.slot.put(entry, given('/'));
    await turns();

    expect(t.slot.get()).toEqual(failed('outdated'));
    expect(t.faults).toHaveLength(1);
    expect(t.nodes).toHaveLength(0);
  });
});

describe('ModuleSlot — без связи', () => {
  const waiting = (
    link: 'offline' | 'signed-out' = 'offline',
    module = 'todo',
  ): SlotState => ({ status: 'waiting', module, link });

  test('код не запрошен и срок не идёт; связь появилась — загрузка со сроком', async () => {
    const t = setup();

    t.slot.put(t.todo.entry, unlinked('/'));

    expect(t.slot.get()).toEqual(waiting());
    expect(t.todo.loads).toEqual([]);
    expect(t.clock.pending()).toEqual([]);

    t.slot.put(t.todo.entry, given('/'));

    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    expect(t.todo.loads).toEqual([0]);
    expect(t.clock.pending()).toEqual([10_000]);
    await t.todo.arrive();
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
  });

  test('кончился вход — waiting называет это; смена причины видна', () => {
    const t = setup();
    const states: SlotState[] = [];
    t.slot.subscribe((state) => states.push(state));

    t.slot.put(t.todo.entry, unlinked('/'));
    t.slot.put(t.todo.entry, unlinked('/assigned'));
    t.slot.put(t.todo.entry, unlinked('/', 'signed-out'));

    expect(states.slice(1)).toEqual([waiting(), waiting('signed-out')]);
  });

  test('показанный модуль при обрыве остаётся и получает данное', async () => {
    const t = await shown(setup());

    t.slot.put(t.todo.entry, unlinked('/'));

    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.todo.updates.at(-1)?.app.link).toBe('offline');
  });

  test('код уже приезжал — показ и без связи', async () => {
    const t = await shown(setup());
    t.slot.put(t.users.entry, given('/users'));

    t.slot.put(t.todo.entry, unlinked('/'));
    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    await t.todo.arrive();

    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
  });

  test('отказ load без связи помечен причиной; связь вернулась — пометки нет', async () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.slot.put(t.todo.entry, unlinked('/'));
    await t.todo.refuse();

    expect(t.slot.get()).toEqual({
      ...failed('unavailable'),
      link: 'offline',
    } as SlotState);

    t.slot.put(t.todo.entry, given('/'));

    expect(t.slot.get()).toEqual(failed('unavailable'));
    expect(t.todo.loads).toEqual([0]);
    expect(t.faults).toHaveLength(1);
  });

  test('slow без связи: «Повторить» ждёт приехавшее, второго load нет', () => {
    const t = setup();
    t.slot.put(t.todo.entry, given('/'));
    t.slot.put(t.todo.entry, unlinked('/'));
    t.clock.advance(10_000);

    t.slot.retry();

    expect(t.slot.get()).toEqual({ status: 'loading', module: 'todo' });
    expect(t.todo.loads).toEqual([0]);
  });
});

/** Из `show` пришло новое данное того же модуля: как переход из показа. */
const lateGiven = async (throws: 'update' | undefined) => {
  const t = setup();
  const entry = t.todo.entry;
  t.todo.throws = throws;
  t.todo.during = () => t.slot.put(entry, given('/?page=1'));

  t.slot.put(entry, given('/'));
  await t.todo.arrive();

  if (throws === undefined) {
    expect(t.todo.updates).toEqual([seen('/'), seen('/?page=1')]);
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
  } else {
    expect(t.slot.get()).toEqual(failed('crashed'));
    expect(t.nodes[0]?.open).toBe(false);
    await turns();
    expect(t.todo.removes).toBe(1);
  }
};

describe('ModuleSlot — keep и kept', () => {
  const put = async (
    t: ReturnType<typeof setup>,
    module: 'todo' | 'users',
  ): Promise<void> => {
    t.slot.put(t[module].entry, given(`/${module}`));
    await t[module].arrive();
  };

  test('сохранённое возвращается после ухода; своя запись update не вызывает', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.keep('note', 'текст');

    expect(t.todo.updates).toEqual([seen('/')]);
    await put(t, 'users');
    await put(t, 'todo');

    expect(t.todo.updates.at(-1)?.kept).toEqual({ note: 'текст' });
  });

  test('update несёт снимок, прочитанный при показе', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.keep('note', 'текст');

    t.slot.put(t.todo.entry, given('/assigned'));

    expect(t.todo.updates.at(-1)).toEqual(seen('/assigned'));
  });

  test('undefined стирает; модуль чужой записи не видит', async () => {
    const t = await shown(setup());
    t.todo.hosts[0]?.keep('note', 'текст');
    await put(t, 'users');
    expect(t.users.updates.at(-1)?.kept).toEqual({});

    await put(t, 'todo');
    t.todo.hosts[1]?.keep('note', undefined);
    await put(t, 'users');
    await put(t, 'todo');

    expect(t.todo.updates.at(-1)?.kept).toEqual({});
  });

  test('черновики приложения: переживают место, владелец — на миг показа', async () => {
    let person = 'anna';
    const drafts = { store: new PageMemoryDrafts(), owner: () => person };
    const first = await shown(setup(drafts));
    first.todo.hosts[0]?.keep('note', 'текст');

    const second = await shown(setup(drafts));
    expect(second.todo.updates[0]?.kept).toEqual({ note: 'текст' });
    expect(drafts.store.read('dmg:kept:anna|todo|note')).toBe('"текст"');

    person = 'bob';
    const third = await shown(setup(drafts));
    expect(third.todo.updates[0]?.kept).toEqual({});
  });

  test('сменился человек при показанном разделе: показ заново с его kept', async () => {
    let person = 'anna';
    const drafts = { store: new PageMemoryDrafts(), owner: () => person };
    drafts.store.write('dmg:kept:bob|todo', '["note"]');
    drafts.store.write('dmg:kept:bob|todo|note', '"боба"');
    const t = await shown(setup(drafts));
    t.todo.hosts[0]?.keep('note', 'анны');

    person = 'bob';
    // До `put` показ ещё прежний: его запись никуда не идёт.
    t.todo.hosts[0]?.keep('note', 'набрано боб');
    await put(t, 'todo');
    await turns();
    t.todo.hosts[0]?.keep('note', 'поздно');

    expect(t.todo.hosts).toHaveLength(2);
    expect(t.todo.removes).toBe(1);
    expect(t.todo.updates.at(-1)?.kept).toEqual({ note: 'боба' });
    expect(t.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(drafts.store.read('dmg:kept:anna|todo|note')).toBe('"анны"');
    expect(drafts.store.read('dmg:kept:bob|todo|note')).toBe('"боба"');

    person = 'anna';
    t.todo.hosts[0]?.keep('note', 'из снятого показа');
    expect(drafts.store.read('dmg:kept:anna|todo|note')).toBe('"анны"');
  });

  test('значение не в JSON — в faults фиксированный текст, модуль жив', async () => {
    const t = await shown(setup());

    t.todo.hosts[0]?.keep('note', 1n);

    expect(t.faults).toEqual([
      ['todo', 'ModuleHost.keep: значение не сериализуется в JSON'],
    ]);
    expect(t.slot.get().status).toBe('shown');
  });
});
