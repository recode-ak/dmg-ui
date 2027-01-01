import { describe, expect, it } from 'bun:test';
import { CoreErrors, ErrorDef, err, type SerializedResult } from 'dmg-core';
import { useTempDir } from 'dmg-core/testing';
import { AddressCodec } from 'dmg-ui';
import {
  type ModuleEntry,
  ModuleShell,
  type PageClient,
  PageWire,
} from 'dmg-ui/web-ui';
import { MemoryPageHistory } from 'dmg-ui/web-ui/testing';
import {
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  TaskCardScreenDef,
  UserCardScreenDef,
} from '../../../platform/ui';
import { exampleCodes } from '../../example-codes';
import { examplePagesRoutes } from '../../web/example-pages.routes';
import { ExamplePagesUiAppDef } from '../../web/example-pages.ui-app';
import { exampleWebPlacements } from '../../web/example-web.placements';
import {
  type DispatchWrap,
  type ExampleTab,
  exampleWorld,
  flush,
  openTab,
  personOf,
  settle,
  TOKEN_ANNA,
  TOKEN_BORIS,
  taskIdOf,
} from '../../web/testing/example-world';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { sendLeave } from '../page-leave/leave-mark';
import { webAppNotes } from '../web-app-notes';

// «Впереди та область, экран в которой открыли последним» на настоящем
// `PageClient`: что переход по истории открывает, а что клиент перечитывает.
// Каркасу всё равно, какой экран в `side`: здесь это «Поручения».

const tmp = useTempDir('example-web-app-front-');
const card = new AddressCodec(ExampleUiSetDef).encode(
  AssignedTasksScreenDef.at({}),
);

/** Входы всех модулей набора: без входа область экрана — «нет такой». */
const ENTRIES = ExampleUiSetDef.modules.map(
  ({ name }) => ({ passport: { name } }) as unknown as ModuleEntry<object>,
);

/** Приложение, маршруты и размещения — те же, что у клиента вкладки. */
const PAGES = {
  app: ExamplePagesUiAppDef,
  routes: examplePagesRoutes,
  placements: exampleWebPlacements,
  notes: async () => webAppNotes(ExampleWebAppUiAppDef),
};

const opened = async () => {
  const world = exampleWorld(tmp().path);
  const history = new MemoryPageHistory();
  const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
    history,
    placements: [{ screen: AssignedTasksScreenDef, region: 'side' }],
  });
  const shell = new ModuleShell<object>({
    ...PAGES,
    client: tab.client,
    entries: ENTRIES,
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
    const shell = new ModuleShell<object>({
      ...PAGES,
      client: tab.client,
      entries: ENTRIES,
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
    new ModuleShell<object>({
      ...PAGES,
      client: tab.client,
      entries: ENTRIES,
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

  // Повтор — не шаг истории и при пустом корне (D-UI-249).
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

    const records = history.entries().length;

    await shell.retry('main');
    await settle(world, tab);

    expect(shell.bars()[0]?.place).toEqual({ kind: 'shown' });
    expect(history.entries()).toHaveLength(records);
    expect(history.current().url).toBe(path);
  });

  it('адреса не было — ничего не открывает', async () => {
    const { shell, history } = await failed();
    const records = history.entries().length;

    await shell.retry('modal');

    expect(history.entries()).toHaveLength(records);
  });
});

/** Бэкенд вызова: `uc` отвечает подменой, пока `stub` её отдаёт. */
const stubbed = (
  uc: string,
  stub: () => Promise<SerializedResult | undefined>,
): DispatchWrap => {
  return (inner) => ({
    dispatch: async (request) => {
      const answer = request.uc.name === uc ? await stub() : undefined;
      return answer ?? inner.dispatch(request);
    },
  });
};

const shellOver = (tab: ExampleTab) =>
  new ModuleShell<object>({
    ...PAGES,
    client: tab.client,
    entries: ENTRIES,
    theme: { get: () => 'light', subscribe: () => () => {} },
    fault: () => {},
    now: Date.now,
  });

describe('экран не прочитан — на настоящем клиенте (D-UI-249)', () => {
  const userId = '00000000-0000-4000-8000-000000000001';
  const path = `/users/userCard?userId=${userId}`;

  it('чтение молчит: «Повторить» показывает карточку там же, где ждали', async () => {
    let calls = 0;
    const silent = Promise.withResolvers<undefined>();
    const world = exampleWorld(
      tmp().path,
      stubbed('getUser', async () => {
        calls += 1;
        return calls === 1 ? silent.promise : undefined;
      }),
    );
    const history = new MemoryPageHistory(path);
    // Размещение — в `side`: ссылкой экран открылся бы там.
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      history,
      placements: [{ screen: UserCardScreenDef, region: 'side' }],
    });
    const shell = shellOver(tab);
    const routing = tab.client.route(path);
    await flush();
    expect(tab.client.region('main').status).toBe('loading');
    const records = history.entries().length;

    await shell.retry('main');
    silent.resolve(undefined);
    await routing;
    await settle(world, tab);

    expect(shell.bars()[0]?.place).toEqual({ kind: 'shown' });
    expect(tab.client.region('side').status).toBe('empty');
    expect(history.entries()).toHaveLength(records);
  });

  it('сервис не ответил: отказ с «Повторить», повтор показывает экран', async () => {
    let lost = true;
    const world = exampleWorld(
      tmp().path,
      stubbed('getUser', async () => {
        if (!lost) return undefined;
        lost = false;
        return err(
          ErrorDef.serialize(
            CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'users' }),
          ),
        );
      }),
    );
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      history: new MemoryPageHistory(path),
    });
    const shell = shellOver(tab);
    await tab.client.route(path);
    await settle(world, tab);
    expect(shell.bars()[0]?.place).toMatchObject({
      kind: 'refused',
      retry: true,
    });

    await shell.retry('main');
    await settle(world, tab);

    expect(shell.bars()[0]?.place).toEqual({ kind: 'shown' });
  });

  it('`_side=zzz` после открытой и закрытой карточки — «такой страницы нет»', async () => {
    const { world, tab, shell } = await opened();
    shell.close('side');

    await tab.client.route('/?_side=zzz');
    await settle(world, tab);

    expect(shell.bars()[1]).toMatchObject({
      open: true,
      front: true,
      place: { kind: 'absent' },
    });
  });

  it('неразборчивый адрес в готовой `side` не закрывает её молча', async () => {
    const { world, tab, shell } = await opened();

    await tab.client.route('/?_side=zzz');
    await settle(world, tab);

    expect(shell.bars()[1]).toMatchObject({
      open: true,
      front: true,
      place: { kind: 'absent' },
    });
  });

  it('выход экрана во время перечитывания — не сбой: панель закрыта', async () => {
    // Очередь экрана держит ответ действия: выход встаёт за ним, а сигнал
    // приходит уже после нажатия.
    const answer = Promise.withResolvers<SerializedResult>();
    const world = exampleWorld(
      tmp().path,
      stubbed('completeTasks', () => answer.promise),
    );
    const tab = await openTab(world, TOKEN_ANNA, 'f', undefined, {
      placements: [{ screen: AssignedTasksScreenDef, region: 'side' }],
    });
    const shell = shellOver(tab);
    await tab.client.route('/');
    await tab.client.openLink(card);
    await settle(world, tab);

    // Назначение Анне перечитывает поручения: сигнал по их подписке.
    const boris = await openTab(world, TOKEN_BORIS, 'b');
    const anna = await openTab(world, TOKEN_ANNA, 'a');
    await boris.client.route('/');
    await anna.client.route('/');
    const assign = async (by: ExampleTab, title: string) => {
      await by.client.submit('main', 'create', { title });
      await by.client.openLink(
        new AddressCodec(ExampleUiSetDef).encode(
          TaskCardScreenDef.at({ taskId: taskIdOf(by, title) }),
        ),
      );
      await by.client.submit('side', 'assign', {
        assigneeId: personOf('anna').uuid,
      });
      await flush();
    };
    // Своё поручение Анна вправе выполнить: ответ этого действия и держит
    // очередь экрана.
    await assign(anna, 'Хлеб');
    await settle(world, tab, anna);
    await tab.client.local('side', 'toggle', {
      taskId: taskIdOf(anna, 'Хлеб'),
    });
    await tab.client.submit('side', 'completeSelected', {});
    const completing = tab.client.confirm('side');
    const closing = tab.client.submit('side', 'close', {});
    await assign(boris, 'Молоко');
    const before: boolean[] = [];
    let refreshing = false;
    tab.client.source('side').subscribe((state) => {
      if (state.status === 'empty') before.push(refreshing);
      refreshing = state.refreshing;
    });
    refreshing = tab.client.region('side').refreshing;
    answer.resolve(
      err(
        ErrorDef.serialize(
          CoreErrors.ACCESS_DENIED.make({
            rule: 'canManageAll',
            denyMessage: 'Нельзя',
          }),
        ),
      ),
    );
    expect((await completing).kind).toBe('refused');
    expect((await closing).kind).toBe('exited');
    await settle(world, tab, boris, anna);

    // Пуста она стала раз — с заметкой выхода и во время перечитывания.
    expect(before).toEqual([true]);
    expect(shell.bars()[1]).toMatchObject({
      open: false,
      place: { kind: 'closed' },
    });
  });
});

describe('«Выйти»: сначала ответ сервера, потом отметка', () => {
  /** Шаги в порядке их наступления; отвечает на выход `answer`. */
  const leaving = (
    answer: () => Promise<Response>,
    person: string | undefined = 'anna-uuid',
  ) => {
    const log: unknown[] = [];
    const sent = sendLeave({
      fetch: (url, init) => {
        log.push([url, init.method, init.keepalive, init.redirect]);
        return answer();
      },
      submit: () => log.push('submit'),
      mark: { set: (uuid) => log.push(['mark', uuid]) },
      note: {
        set: (uuid) => log.push(['note', uuid]),
        clear: () => log.push('unnote'),
      },
      person,
      left: () => log.push('left'),
    });
    return { log, sent };
  };

  const NOTED = ['note', 'anna-uuid'];
  // Ответ 303 не разворачивается: cookie стёрта им, а не страницей следом.
  const POSTED = ['/_leave', 'POST', true, 'manual'];

  it('отметка появляется после ответа, а не до; следом свой уход', async () => {
    const answered = Promise.withResolvers<Response>();
    const { log, sent } = leaving(() => answered.promise);

    expect(log).toEqual([NOTED, POSTED]);
    answered.resolve(new Response(null));
    await sent;

    expect(log).toEqual([
      NOTED,
      POSTED,
      'unnote',
      ['mark', 'anna-uuid'],
      'left',
    ]);
  });

  it('неразвёрнутый переход — тоже принято', async () => {
    const redirect = { ok: false, type: 'opaqueredirect' } as Response;
    const { log, sent } = leaving(async () => redirect);

    await sent;

    expect(log).toContain('left');
    expect(log).not.toContain('submit');
  });

  it.each([
    ['отказ', async () => new Response(null, { status: 403 })],
    ['бросок', () => Promise.reject(new Error('нет сети'))],
  ])(
    '%s — форма отправляется сама, записка остаётся',
    async (_name, answer) => {
      const { log, sent } = leaving(answer);

      await sent;

      expect(log).toEqual([NOTED, POSTED, 'submit']);
    },
  );
});
