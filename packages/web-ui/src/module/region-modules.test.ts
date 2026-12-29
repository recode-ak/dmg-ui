import { describe, expect, test } from 'bun:test';
import type { AddressJson } from 'dmg-ui';
import { ManualPageClock } from '../../testing';
import type {
  PageViewState,
  PageViewStatus,
} from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ModuleEntry, ModuleSlotGiven } from './module.types';
import { ModuleSlot } from './module-slot';
import { RegionModules } from './region-modules';

const LIST = { screen: 'exampleUi/todo/taskList', params: { page: 0 } };
const NEXT = { screen: 'exampleUi/todo/taskList', params: { page: 1 } };
const ME = { screen: 'exampleUi/profile/profileSummary', params: {} };
const ALIEN = { screen: 'exampleUi/users/userCard', params: {} };

const state = (
  status: PageViewStatus,
  address?: AddressJson,
): PageViewState => ({
  status,
  refreshing: false,
  issues: [],
  ...(address === undefined ? {} : { address }),
});

const given = (address: AddressJson): ModuleSlotGiven => ({
  app: {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    theme: 'light',
    link: 'online',
    readOnly: false,
  },
  at: { kind: 'page', region: 'main', href: JSON.stringify(address) },
});

/** Узел — пустой объект; модули пишут журнал. */
const setup = () => {
  const log: string[] = [];
  /** Модули, чей показ сейчас бросает. */
  const broken = new Set<string>();
  const entry = (name: string): ModuleEntry<object> => ({
    passport: {
      contract: 1,
      name,
      label: name,
      routes: [],
      menu: [],
    },
    load: async () => ({
      contract: 1,
      show: (_node, first) => {
        log.push(`show ${name} ${first.at.kind === 'page' && first.at.href}`);
        if (broken.has(name)) throw new Error(`бросок показа ${name}`);
        return {
          update: (next) => {
            log.push(
              `update ${name} ${next.at.kind === 'page' && next.at.href}`,
            );
          },
          remove: () => {},
        };
      },
    }),
  });
  const entries = [entry('todo'), entry('profile')];
  const regions = {
    main: new ViewCell<PageViewState>(state('empty')),
    side: new ViewCell<PageViewState>(state('empty')),
  };
  const attach = (region: 'main' | 'side') => {
    const slot = new ModuleSlot<object>(
      { open: () => ({}), close: () => log.push(`close ${region}`) },
      {
        clock: new ManualPageClock(),
        limitMs: 10_000,
        go: () => {},
        faults: (_module, error) => {
          if (broken.size === 0) throw error;
        },
      },
    );
    const modules = new RegionModules<object>({
      client: { source: (name) => regions[name as 'main' | 'side'] },
      region,
      slot,
      entries,
      given,
    });
    return { slot, stop: modules.start() };
  };
  return { log, broken, regions, attach };
};

const turns = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const href = JSON.stringify;

describe('RegionModules', () => {
  test('модуль выбирает экран области; адрес чужого модуля — смена', async () => {
    const t = setup();
    const main = t.attach('main');
    t.regions.main.set(state('loading', LIST));
    await turns();
    t.regions.main.set(state('ready', ME));
    await turns();

    expect(t.log).toEqual([
      `show todo ${href(LIST)}`,
      'close main',
      `show profile ${href(ME)}`,
    ]);
    expect(main.slot.get()).toEqual({ status: 'shown', module: 'profile' });
  });

  test('update — только на новое данное, а не на каждое состояние области', async () => {
    const t = setup();
    t.attach('main');
    t.regions.main.set(state('ready', LIST));
    await turns();
    t.regions.main.set(state('ready', LIST));
    t.regions.main.set(state('ready', NEXT));
    await turns();

    expect(t.log).toEqual([
      `show todo ${href(LIST)}`,
      `update todo ${href(NEXT)}`,
    ]);
  });

  test('области main и side держат разные модули', async () => {
    const t = setup();
    const main = t.attach('main');
    const side = t.attach('side');
    t.regions.main.set(state('ready', LIST));
    t.regions.side.set(state('ready', ME));
    await turns();

    expect(main.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(side.slot.get()).toEqual({ status: 'shown', module: 'profile' });
  });

  test('отказ, пустая область и экран без модуля — clear; затем показ заново', async () => {
    for (const gone of [
      state('refused', LIST),
      state('empty'),
      state('ready', ALIEN),
    ]) {
      const t = setup();
      const main = t.attach('main');
      t.regions.main.set(state('ready', LIST));
      await turns();
      t.regions.main.set(gone);

      expect(main.slot.get()).toEqual({ status: 'empty' });
      t.regions.main.set(state('ready', LIST));
      await turns();
      expect(main.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    }
  });

  test('после crashed: то же данное молчит, новый адрес раздела показывает заново', async () => {
    const t = setup();
    const main = t.attach('main');
    t.broken.add('todo');
    t.regions.main.set(state('ready', LIST));
    await turns();
    t.broken.clear();

    t.regions.main.set(state('ready', LIST));
    await turns();
    expect(main.slot.get()).toEqual({
      status: 'failed',
      module: 'todo',
      reason: 'crashed',
    });
    expect(t.log).toEqual([`show todo ${href(LIST)}`, 'close main']);

    t.regions.main.set(state('ready', NEXT));
    await turns();
    expect(main.slot.get()).toEqual({ status: 'shown', module: 'todo' });
    expect(t.log.at(-1)).toBe(`show todo ${href(NEXT)}`);
  });

  test('остановка: место пусто, область больше не слушается', async () => {
    const t = setup();
    const main = t.attach('main');
    t.regions.main.set(state('ready', LIST));
    await turns();
    main.stop();
    t.regions.main.set(state('ready', ME));

    expect(main.slot.get()).toEqual({ status: 'empty' });
  });
});
