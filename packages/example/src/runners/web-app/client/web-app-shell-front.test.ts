import { describe, expect, it } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { AddressCodec } from 'dmg-ui';
import { type PageClient, PageWire } from 'dmg-ui/web-ui';
import { MemoryPageHistory } from 'dmg-ui/web-ui/testing';
import {
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  UserCardScreenDef,
} from '../../../platform/ui';
import { exampleCodes } from '../../example-codes';
import { ExamplePagesUiAppDef } from '../../web/example-pages.ui-app';
import {
  exampleWorld,
  openTab,
  settle,
  TOKEN_ANNA,
} from '../../web/testing/example-world';
import { WebAppShell } from './web-app-shell';

// «Впереди та область, экран в которой открыли последним» на настоящем
// `PageClient`: что переход по истории открывает, а что клиент перечитывает.
// Каркасу всё равно, какой экран в `side`: здесь это «Назначенные мне».

const tmp = useTempDir('example-web-app-front-');
const card = new AddressCodec(ExampleUiSetDef).encode(
  AssignedTasksScreenDef.at({}),
);

const opened = async () => {
  const world = exampleWorld(tmp().path);
  const history = new MemoryPageHistory();
  const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
    history,
    placements: [{ screen: AssignedTasksScreenDef, region: 'side' }],
  });
  const shell = new WebAppShell({
    client: tab.client,
    entries: [],
    theme: { get: () => 'light', subscribe: () => () => {} },
    fault: () => {},
    now: Date.now,
  });
  const seen: string[] = [];
  shell.watch((bars) => {
    const front = bars.find((bar) => bar.front)?.region;
    if (front !== undefined && seen.at(-1) !== front) seen.push(front);
  });
  await tab.client.route('/');
  await tab.client.openLink(card);
  await settle(world, tab);
  return { world, tab, history, shell, seen };
};

const statuses = (client: PageClient) => [
  client.region('main').status,
  client.region('side').status,
];

describe('впереди область — на настоящем клиенте', () => {
  it('перечитывание после обрыва не открывает: впереди остаётся side', async () => {
    const { world, tab, seen } = await opened();
    const before = [...seen];
    const loading: string[] = [];
    for (const region of ['main', 'side'] as const) {
      tab.client.source(region).subscribe((state) => {
        if (state.status === 'loading' || state.refreshing) {
          loading.push(`${region}:${state.status}`);
        }
      });
    }

    const again = await new PageWire(world.host).connect(TOKEN_ANNA);
    if (!again.ok) throw new Error('нет связи');
    await tab.client.attach(again.value);

    expect(before).toEqual(['main', 'side']);
    expect(loading).toEqual(['main:ready', 'side:ready']);
    expect(seen).toEqual(before);
    expect(statuses(tab.client)).toEqual(['ready', 'ready']);
  });

  it('«Назад», открывший обе области, оставляет впереди side', async () => {
    const { world, tab, history, seen } = await opened();
    await tab.client.route('/menu');
    await settle(world, tab);
    tab.client.close('side');
    await history.settled();
    await tab.client.route('/?page=1');
    await settle(world, tab);
    expect(statuses(tab.client)).toEqual(['ready', 'empty']);
    seen.length = 0;

    await history.back();
    await history.back();
    await settle(world, tab);

    expect(statuses(tab.client)).toEqual(['ready', 'ready']);
    expect(seen.at(-1)).toBe('side');
  });
});

describe('неразборчивая соседняя область — на настоящем клиенте', () => {
  it('`_side=zzz`: слово стоит впереди и закрывается', async () => {
    // Вкладка открыта сразу этим адресом: соседней области ещё не было.
    const world = exampleWorld(tmp().path);
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      history: new MemoryPageHistory(),
      placements: [],
    });
    const shell = new WebAppShell({
      client: tab.client,
      entries: [],
      theme: { get: () => 'light', subscribe: () => () => {} },
      fault: () => {},
      now: Date.now,
    });

    await tab.client.route('/?_side=zzz');
    await settle(world, tab);
    const side = () => shell.bars()[1];
    expect(side()).toMatchObject({
      open: true,
      front: true,
      place: { kind: 'absent' },
    });

    shell.close('side');
    expect(side()).toMatchObject({ open: false, place: { kind: 'closed' } });
  });
});

describe('«Повторить» — на настоящем клиенте', () => {
  const user = new AddressCodec(ExampleUiSetDef).encode(
    UserCardScreenDef.at({ userId: '00000000-0000-4000-8000-000000000001' }),
  );

  /** Код вкладки: карточка человека не загрузится в первый раз. */
  const lostOnce = () => {
    let lost = true;
    return exampleCodes(
      {
        get user(): undefined {
          if (!lost) return undefined;
          lost = false;
          throw new Error('кусок не загрузился');
        },
      },
      ExamplePagesUiAppDef,
    );
  };

  const shellOf = (tab: Awaited<ReturnType<typeof openTab>>) =>
    new WebAppShell({
      client: tab.client,
      entries: [],
      theme: { get: () => 'light', subscribe: () => () => {} },
      fault: () => {},
      now: Date.now,
    });

  /** Карточка человека не открылась в `side`. */
  const failed = async () => {
    const world = exampleWorld(tmp().path);
    const history = new MemoryPageHistory();
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      history,
      placements: [{ screen: UserCardScreenDef, region: 'side' }],
      codes: lostOnce(),
    });
    const shell = shellOf(tab);
    await tab.client.route('/');
    await settle(world, tab);
    await expect(tab.client.openLink(user)).rejects.toThrow();
    await settle(world, tab);
    return { world, tab, history, shell };
  };

  it('открывает тот адрес, что не открылся; «Назад» — куда вёл до отказа', async () => {
    const { world, tab, history, shell } = await failed();
    expect(shell.bars()[1]?.place).toEqual({ kind: 'failed' });

    await shell.retry('side');
    await settle(world, tab);

    expect(shell.bars()[1]).toMatchObject({ place: { kind: 'shown' } });
    expect(tab.client.region('side').address).toEqual(user);

    await history.back();
    await settle(world, tab);
    expect(tab.client.region('side').status).toBe('empty');
    expect(tab.client.region('main').status).toBe('ready');
    expect(history.current().url).toBe('/');
  });

  // Запись истории здесь прибавляется: место пустого корня пусто, и
  // `PageHistory` видит смену места. «Назад» с неё — на тот же адрес.
  it('корень: первый же адрес не открылся — «Повторить» открывает его', async () => {
    const world = exampleWorld(tmp().path);
    const path = '/users/userCard?userId=00000000-0000-4000-8000-000000000001';
    const history = new MemoryPageHistory(path);
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      history,
      placements: [{ screen: UserCardScreenDef, region: 'main' }],
      codes: lostOnce(),
    });
    const shell = shellOf(tab);
    await expect(tab.client.route(path)).rejects.toThrow();
    await settle(world, tab);
    expect(shell.bars()[0]?.place).toEqual({ kind: 'failed' });

    await shell.retry('main');
    await settle(world, tab);
    expect(shell.bars()[0]?.place).toEqual({ kind: 'shown' });

    await history.back();
    await settle(world, tab);
    expect(history.current().url).toBe(path);
  });

  it('адреса не было — ничего не открывает', async () => {
    const { shell, history } = await failed();
    const records = history.entries().length;

    await shell.retry('modal');

    expect(history.entries()).toHaveLength(records);
  });
});
