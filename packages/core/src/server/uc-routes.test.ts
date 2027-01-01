import { describe, expect, test } from 'bun:test';
import { AppDef, ModuleDef, type SerializedResult, UseCaseDef } from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  ExampleAppDef,
  GetTaskUcDef,
  ListTasksUcDef,
  RemoveUserUcDef,
  TodoModuleDef,
  UsersModuleDef,
} from 'dmg-core/testing/example';
import {
  ExampleUiSetDef,
  LIST_ID,
  OWNER,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import {
  PlugUiSetDef,
  ServiceUiModuleDef,
  SummaryScreenDef,
} from '../../testing/ui-plug.fixture';
import {
  StubCallerSource,
  StubTransport,
} from '../../testing/ui-server.fixture';
import { PlugDef } from '../manifest/plug-def';
import { type AnyUiAppDef, UiAppDef } from '../manifest/ui-app-def';
import { type AnyUiSetDef, UiSetDef } from '../manifest/ui-set-def';
import { ModuleApiDispatch } from './module-api-dispatch';
import { SessionReach } from './session-reach';
import { UcRoutes } from './uc-routes';
import { UiServer } from './ui-server';

// Маршрут вызова на сервере: пара (модуль, UC) → Def в объединении объявленного
// экранами и узлами канала; модуль сверяется по `DefIndex`. Проверяется через сессию сервера: `UcRoutes`
// собирает `UiServer`.

const NODE = 'testChannel/join';

type Nodes = ConstructorParameters<typeof UiServer>[0]['nodes'];

const setup = (nodes: Nodes = []) => {
  const logger = new MemoryLogger();
  const transport = new StubTransport();
  const apis = [TodoModuleDef, UsersModuleDef].map(
    (def) => new ModuleApi(def, transport, logger),
  );
  const server = new UiServer({
    set: ExampleUiSetDef,
    dispatch: new ModuleApiDispatch(apis),
    context: { bus: new AwaitingBus(), logger },
    nodes,
  });
  const session = server.session(new StubCallerSource(OWNER));
  return { logger, transport, session };
};

const call = (module: string, uc: string) => ({
  module,
  uc,
  input: {},
  requestId: 'r-call',
});

/** Отказ вызова: код и payload ошибки; успех — `undefined`. */
const refusal = (res: SerializedResult) => (res.ok ? undefined : res.error);

/** Query-UC `name` своего модуля: тот же агрегат, что у `listTasks`. */
const queryUc = (name: string) =>
  UseCaseDef.define({
    name,
    label: 'Запрос',
    description: 'UC с заданным именем для проверки маршрута.',
    type: 'query',
    aggregate: ListTasksUcDef.aggregate,
    callers: ['user'],
    policy: ListTasksUcDef.policy,
    input: v.object({}),
    output: v.object({}),
    errors: [],
  });

const UNKNOWN = 'вызов UC, неизвестного приложению';

describe('UcRoutes — маршрут UC по паре (module, uc)', () => {
  test('UC экрана — команда модулю UC', async () => {
    const { transport, session } = setup();

    await session.call(call('todo', 'listTasks'));

    expect(transport.sent).toMatchObject([
      { module: 'todo', command: { uc: 'listTasks', input: {} } },
    ]);
  });

  test('UC узла канала — модуль по DefIndex, узла в вызове нет', async () => {
    const { transport, session } = setup([
      { id: NODE, uses: [RemoveUserUcDef], listens: [] },
    ]);

    await session.call(call('users', 'removeUser'));

    expect(transport.sent).toMatchObject([
      { module: 'users', command: { uc: 'removeUser' } },
    ]);
  });

  test('один UC в экране и в узле канала — один маршрут, вызов исполнен', async () => {
    const { transport, session } = setup([
      { id: NODE, uses: [ListTasksUcDef], listens: [] },
    ]);

    const res = await session.call(call('todo', 'listTasks'));

    expect(res.ok).toBe(true);
    expect(transport.names()).toEqual(['listTasks']);
  });

  test('UC, не объявленный ни экраном, ни узлом, — OPERATION_NOT_FOUND с настоящим модулем и warn', async () => {
    const { logger, transport, session } = setup();

    const res = await session.call(call('todo', 'getTask'));

    expect(refusal(res)).toMatchObject({
      code: 'OPERATION_NOT_FOUND',
      payload: { module: 'todo', uc: 'getTask' },
    });
    expect(transport.sent).toEqual([]);
    expect(logger.records.map((r) => r.level)).toEqual(['warn']);
    expect(logger.records.map((r) => r.meta)).toEqual([
      { module: 'todo', uc: 'getTask' },
    ]);
  });

  test('UC уведомления (getTaskAssignee) недоступен сессии — OPERATION_NOT_FOUND { module: todo, uc }', async () => {
    const { transport, session } = setup();

    const res = await session.call(call('todo', 'getTaskAssignee'));

    expect(refusal(res)).toMatchObject({
      code: 'OPERATION_NOT_FOUND',
      payload: { module: 'todo', uc: 'getTaskAssignee' },
    });
    expect(transport.sent).toEqual([]);
  });

  test('имя UC верное, модуль чужой — OPERATION_NOT_FOUND, диспетчер не вызван', async () => {
    const { logger, transport, session } = setup();

    const res = await session.call(call('users', 'listTasks'));

    expect(refusal(res)).toMatchObject({
      code: 'OPERATION_NOT_FOUND',
      payload: { module: 'users', uc: 'listTasks' },
    });
    expect(transport.sent).toEqual([]);
    expect(logger.records.map((r) => [r.message, r.meta])).toEqual([
      [UNKNOWN, { module: 'users' }],
    ]);
  });

  test('неизвестный модуль — OPERATION_NOT_FOUND с этим модулем, диспетчер не вызван', async () => {
    const { logger, transport, session } = setup();

    const res = await session.call(call('missing', 'listTasks'));

    expect(refusal(res)).toMatchObject({
      code: 'OPERATION_NOT_FOUND',
      payload: { module: 'missing', uc: 'listTasks' },
    });
    expect(transport.sent).toEqual([]);
    expect(logger.records.map((r) => [r.message, r.meta])).toEqual([
      [UNKNOWN, undefined],
    ]);
  });

  test('строка постороннего вместо имён в лог не идёт', async () => {
    const { logger, session } = setup();

    await session.call(call('spam.example', 'listTasks'));
    await session.call(call('todo', 'spam.example'));

    expect(JSON.stringify(logger.records)).not.toContain('spam.example');
    expect(logger.records).toHaveLength(1);
  });

  test('warn отказа — раз на сессию на вид; отказ — каждый раз', async () => {
    const { logger, session } = setup();

    const first = await session.call(call('todo', 'getTask'));
    const again = await session.call(call('todo', 'getTask'));
    await session.call(call('todo', 'getTaskAssignee'));
    await session.call(call('todo', 'x1'));
    await session.call(call('todo', 'x2'));

    expect(refusal(again)).toEqual(refusal(first));
    expect(logger.records.map((r) => [r.message, r.meta])).toEqual([
      ['вызов UC вне объявленного', { module: 'todo', uc: 'getTask' }],
      [UNKNOWN, { module: 'todo' }],
    ]);
  });

  test('одноимённые UC двух модулей различаются модулем вызова', async () => {
    const twin = queryUc('listTasks');
    const sibling = ModuleDef.define({
      name: 'sibling',
      label: 'Сосед',
      description: 'Модуль с UC, одноимённым UC модуля todo.',
      dependsOn: [],
      aggregates: [ListTasksUcDef.aggregate],
      useCases: [twin],
      reactions: [],
      jobs: [],
    });
    const logger = new MemoryLogger();
    const transport = new StubTransport();
    const server = new UiServer({
      set: UiSetDef.define({
        name: 'siblingUi',
        label: 'UI с двумя модулями',
        description: 'Набор UI с одноимёнными UC разных модулей.',
        app: AppDef.define({
          name: 'sibling',
          label: 'Приложение',
          description: 'Приложение с одноимёнными UC.',
          modules: [TodoModuleDef, UsersModuleDef, sibling],
        }),
        modules: [TodoUiModuleDef],
      }),
      dispatch: new ModuleApiDispatch(
        [TodoModuleDef, UsersModuleDef, sibling].map(
          (def) => new ModuleApi(def, transport, logger),
        ),
      ),
      context: { bus: new AwaitingBus(), logger },
      nodes: [{ id: NODE, uses: [twin], listens: [] }],
    });
    const session = server.session(new StubCallerSource(OWNER));

    await session.call(call('todo', 'listTasks'));
    await session.call(call('sibling', 'listTasks'));

    expect(transport.sent.map((s) => s.module)).toEqual(['todo', 'sibling']);
  });

  test('два одноимённых UC одного модуля в узле — бросок с модулем и именем UC', () => {
    const first = queryUc('listTasks');
    const second = queryUc('listTasks');
    const twins = ModuleDef.define({
      name: 'twins',
      label: 'Двойники',
      description: 'Модуль с двумя UC одного имени.',
      dependsOn: [],
      aggregates: [ListTasksUcDef.aggregate],
      useCases: [first, second],
      reactions: [],
      jobs: [],
    });
    const logger = new MemoryLogger();
    const build = () =>
      new UiServer({
        set: UiSetDef.define({
          name: 'twinsUi',
          label: 'UI с двойниками',
          description: 'Набор UI с одноимёнными UC одного модуля.',
          app: AppDef.define({
            name: 'twins',
            label: 'Приложение',
            description: 'Приложение с одноимёнными UC одного модуля.',
            modules: [TodoModuleDef, UsersModuleDef, twins],
          }),
          modules: [TodoUiModuleDef],
        }),
        dispatch: new ModuleApiDispatch([]),
        context: { bus: new AwaitingBus(), logger },
        nodes: [{ id: NODE, uses: [first, second], listens: [] }],
      });

    expect(build).toThrow('в модуле twins два UC с именем listTasks');
  });

  test('узел канала с id экрана — бросок с id узла', () => {
    expect(() =>
      setup([{ id: LIST_ID, uses: [ListTasksUcDef], listens: [] }]),
    ).toThrow(LIST_ID);
  });

  test('UC вне модулей приложения — бросок с именем UC', () => {
    const stray = UseCaseDef.define({
      name: 'strayQuery',
      label: 'Чужой',
      description: 'UC, которого нет ни в одном модуле приложения.',
      type: 'query',
      aggregate: ListTasksUcDef.aggregate,
      callers: ['user'],
      policy: ListTasksUcDef.policy,
      input: v.object({}),
      output: v.object({}),
      errors: [],
    });

    expect(() => setup([{ id: NODE, uses: [stray], listens: [] }])).toThrow(
      'strayQuery',
    );
  });
});

describe('UcRoutes — действия уведомлений', () => {
  test('UC действия уведомления — маршрут сессии, но не уведомителя', async () => {
    const farewell = UiScene.notification('farewell', {
      actions: {
        remove: {
          label: 'Удалить',
          description: 'Удаляет пользователя из уведомления.',
          uc: RemoveUserUcDef,
          input: { userId: 'assigneeId' },
          reply: 'Удалён.',
        },
      },
    });
    const scene = new UiScene({ screens: [], notifications: [farewell] });
    const logger = new MemoryLogger();
    const transport = new StubTransport();
    const server = new UiServer({
      set: scene.set,
      dispatch: new ModuleApiDispatch(
        [TodoModuleDef, UsersModuleDef].map(
          (def) => new ModuleApi(def, transport, logger),
        ),
      ),
      context: { bus: new AwaitingBus(), logger },
    });
    const session = server.session(new StubCallerSource(OWNER));

    await session.call(call('users', 'removeUser'));
    const notifier = UcRoutes.forNotifications({
      set: scene.set,
    }).route('users', 'removeUser');

    expect(transport.names()).toEqual(['removeUser']);
    expect(notifier.ok).toBe(false);
    if (!notifier.ok) expect(notifier.error.code).toBe('OPERATION_NOT_FOUND');
  });
});

describe('UcRoutes — действие-ссылка уведомления (D-UI-168)', () => {
  test('ссылка маршрута не даёт: сессия собирается, UC соседнего действия — маршрут', async () => {
    const invite = UiScene.notification('invite', {
      actions: {
        join: {
          label: 'Войти',
          description: 'Приглашение в группу.',
          link: 'invite',
        },
        remove: {
          label: 'Удалить',
          description: 'Удаляет пользователя из уведомления.',
          uc: RemoveUserUcDef,
          input: { userId: 'assigneeId' },
          reply: 'Удалён.',
        },
      },
    });
    const scene = new UiScene({ screens: [], notifications: [invite] });
    const logger = new MemoryLogger();
    const transport = new StubTransport();
    const server = new UiServer({
      set: scene.set,
      dispatch: new ModuleApiDispatch(
        [TodoModuleDef, UsersModuleDef].map(
          (def) => new ModuleApi(def, transport, logger),
        ),
      ),
      context: { bus: new AwaitingBus(), logger },
    });
    const session = server.session(new StubCallerSource(OWNER));

    await session.call(call('users', 'removeUser'));

    expect(transport.names()).toEqual(['removeUser']);
  });
});

describe('UcRoutes — вклады в места экранов', () => {
  test('у экрана с местом — UC вариантов и reads вкладов; без вклада в наборе — нет', () => {
    const routes = (set: AnyUiSetDef) =>
      UcRoutes.forSession({ set }, [], SessionReach.of(set));
    const withPlugs = routes(PlugUiSetDef);
    const bare = routes(
      UiSetDef.define({
        name: 'bareUi',
        label: 'Без вклада',
        description: 'Сервис без потребителя.',
        app: ExampleAppDef,
        modules: [ServiceUiModuleDef],
      }),
    );

    for (const uc of ['listTasks', 'completeTasks', 'createTask']) {
      expect(withPlugs.route('todo', uc).ok).toBe(true);
      expect(bare.route('todo', uc).ok).toBe(false);
    }
  });
});

describe('UcRoutes — вклады в места уведомлений', () => {
  test('уведомителю — reads вкладов мест уведомления, но не UC их вариантов', () => {
    const socket = UiScene.socket();
    const notice = UiScene.notification('caseOpened', {
      reads: [],
      sockets: [{ socket, at: 'part' }],
    });
    const plug = PlugDef.define({
      name: 'tasksPart',
      label: 'Задачи',
      description: 'Вклад с чтением и решением.',
      socket,
      key: 'tasks',
      reads: [ListTasksUcDef],
      data: v.object({}),
      texts: {},
      variants: {
        completeAll: {
          label: 'Выполнить все',
          description: 'Решение вклада.',
          effect: 'выполнит задачи',
          uc: CompleteTasksUcDef,
        },
      },
    });
    const routes = (consumer: boolean) =>
      UcRoutes.forNotifications({
        set: new UiScene({
          screens: [],
          notifications: [notice],
          sockets: [socket],
          ...(consumer ? { consumer: { plugs: [plug] } } : {}),
        }).set,
      });

    expect(routes(true).route('todo', 'listTasks').ok).toBe(true);
    expect(routes(true).route('todo', 'completeTasks').ok).toBe(false);
    expect(routes(false).route('todo', 'listTasks').ok).toBe(false);
  });
});

describe('UcRoutes — приложение сервера (D-UI-284)', () => {
  const own = UiScene.screen('own', { reads: [ListTasksUcDef] });
  const foreign = UiScene.screen('foreign', { reads: [GetTaskUcDef] });
  const notice = (name: string, uc: typeof RemoveUserUcDef) =>
    UiScene.notification(name, {
      actions: {
        press: {
          label: 'Нажать',
          description: 'Действие уведомления.',
          uc,
          input: { userId: 'assigneeId' },
          reply: 'Готово.',
        },
      },
    });
  const mine = notice('mine', RemoveUserUcDef);
  const theirs = UiScene.notification('theirs', {
    actions: {
      press: {
        label: 'Нажать',
        description: 'Действие чужого уведомления.',
        uc: CompleteTasksUcDef,
        input: {},
        reply: 'Готово.',
      },
    },
  });
  const ownStory = UiScene.story('mineStory', [own]);
  const foreignStory = UiScene.story('theirStory', [foreign]);
  const parts = {
    screens: [own, foreign],
    stories: [ownStory, foreignStory],
    notifications: [mine, theirs],
    appStories: [ownStory],
    appNotifications: [mine],
  };
  const scene = new UiScene(parts);
  const routes = (
    app: AnyUiAppDef | undefined,
    channel: Parameters<typeof UcRoutes.forSession>[1] = [],
  ) =>
    UcRoutes.forSession(
      { set: scene.set },
      channel,
      SessionReach.of(scene.set, app),
    );

  test('операции своего экрана и уведомления найдены, чужих — нет', () => {
    const narrow = routes(scene.app);

    expect(narrow.route('todo', 'listTasks').ok).toBe(true);
    expect(narrow.route('users', 'removeUser').ok).toBe(true);
    expect(narrow.route('todo', 'getTask').ok).toBe(false);
    expect(narrow.route('todo', 'completeTasks').ok).toBe(false);
  });

  test('uses узла канала открыты и тогда, когда экран их чужой', () => {
    const narrow = routes(scene.app, [
      { id: NODE, uses: [GetTaskUcDef], listens: [] },
    ]);

    expect(narrow.route('todo', 'getTask').ok).toBe(true);
  });

  test('без app — весь набор', () => {
    const wide = routes(undefined);

    expect(wide.route('todo', 'getTask').ok).toBe(true);
    expect(wide.route('todo', 'completeTasks').ok).toBe(true);
  });

  test('вклад в место своего экрана: его чтения и UC вариантов найдены', () => {
    const app = UiAppDef.define({
      name: 'plugApp',
      label: 'Приложение со вкладом',
      description: 'Приложение с экраном, у которого место.',
      set: PlugUiSetDef,
      channel: 'mini-channel',
      stories: [],
      entries: { start: UiScene.entry(SummaryScreenDef) },
    });
    const narrow = UcRoutes.forSession(
      { set: PlugUiSetDef },
      [],
      SessionReach.of(PlugUiSetDef, app),
    );

    for (const uc of ['listTasks', 'completeTasks', 'createTask']) {
      expect(narrow.route('todo', uc).ok).toBe(true);
    }
  });

  test('приложение другого набора — бросок', () => {
    const other = new UiScene(parts).app;

    expect(() => routes(other)).toThrow(
      'приложение miniConsole другого набора',
    );
  });

  test('UiServer берёт app в маршруты и отдаёт его наружу', async () => {
    const logger = new MemoryLogger();
    const transport = new StubTransport();
    const server = new UiServer({
      set: scene.set,
      app: scene.app,
      dispatch: new ModuleApiDispatch(
        [TodoModuleDef, UsersModuleDef].map(
          (def) => new ModuleApi(def, transport, logger),
        ),
      ),
      context: { bus: new AwaitingBus(), logger },
    });
    const session = server.session(new StubCallerSource(OWNER));

    const res = await session.call(call('todo', 'getTask'));

    expect(server.app).toBe(scene.app);
    expect(refusal(res)).toMatchObject({ code: 'OPERATION_NOT_FOUND' });
    expect(transport.sent).toEqual([]);
  });
});
