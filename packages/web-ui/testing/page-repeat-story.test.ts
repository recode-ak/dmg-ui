import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  ok,
  type Result,
} from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleApp,
  ExampleAppDef,
  type ExampleUser,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  FORM_TEXTS,
  type LoadContext,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
} from 'dmg-ui/example';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0, UiScene } from 'dmg-ui/testing/fixtures';
import { PAGE_CHANNEL, PageRouteDef } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { PageClient } from '../src/client/page-client';
import { PAGE_NOTES } from '../src/client/page-client.const';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';
import type { ClientEnd, PageServerPort } from '../src/wire/page-wire.types';
import { ManualPageClock } from './manual-page-clock';

// Повтор безвреден на странице (D-UI-294): отказ приходит через настоящий
// провод, слова те же, что у беседы (`conversation-repeat.test.ts`).

const A = testUuid(1);
const tmp = useTempDir('dmg-ui-page-repeat-');
const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });

const RepeatCardDef = ScreenDef.define({
  name: 'taskCard',
  label: 'Задача',
  description: 'Карточка задачи с повтором.',
  params: v.strictObject({}),
  reads: [ListTasksUcDef],
  refresh: [{ event: TaskEvents.created, subject: 'ownerId' }],
  data: v.object({ count: v.pipe(v.number(), v.description('Задач')) }),
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Отмечает задачу выполненной.',
      uc: CompleteTaskUcDef,
      repeat: true,
    },
    plain: {
      label: 'Сдать',
      description: 'То же без повтора.',
      uc: CompleteTaskUcDef,
    },
  },
});

class RepeatCardCode extends ScreenCode<typeof RepeatCardDef, ExampleUser> {
  override readonly actions: Partial<
    ActionSteps<typeof RepeatCardDef, ExampleUser>
  > = {
    complete: {
      command: () => ({ taskId: testUuid(9) }),
      done: () => RepeatCardDef.at({}),
    },
    plain: {
      command: () => ({ taskId: testUuid(9) }),
      done: () => RepeatCardDef.at({}),
    },
  };

  override async load({
    read,
  }: LoadContext<typeof RepeatCardDef>): Promise<
    Result<DataOf<typeof RepeatCardDef>, DomainError>
  > {
    const listed = await read(ListTasksUcDef, {});
    return listed.ok ? ok({ count: listed.value.length }) : listed;
  }
}

/** Куда уйти с карточки. */
const AsideDef = ScreenDef.define({
  name: 'aside',
  label: 'Другое',
  description: 'Экран без дел.',
  data: v.object({}),
  reads: [],
  actions: {},
});

class AsideCode extends ScreenCode<typeof AsideDef, ExampleUser> {
  override async load() {
    return ok({});
  }
}

const ModuleDef = UiModuleDef.define({
  name: 'repeatCards',
  label: 'Карточки',
  description: 'Карточка с повтором и экран без дел.',
  screens: [RepeatCardDef, AsideDef],
  stories: [],
});
const SetDef = UiSetDef.define({
  name: 'repeatCardUi',
  label: 'Набор карточки',
  description: 'Карточка.',
  app: ExampleAppDef,
  modules: [ModuleDef],
});
const app = UiAppDef.define({
  name: 'repeatCard',
  label: 'Карточка',
  description: 'Приложение из одной карточки.',
  set: SetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: UiScene.entry(RepeatCardDef, {}),
    aside: UiScene.entry(AsideDef, {}),
  },
});
const page = { label: 'Страница', description: 'Страница.', visible: true };
const routes = [
  PageRouteDef.define({ ...page, name: 'card', path: '/', entry: 'start' }),
  PageRouteDef.define({
    ...page,
    name: 'aside',
    path: '/aside',
    entry: 'aside',
  }),
];
const codes = AppCodeLoaders.of(app, [
  CodeLoaders.of(ModuleDef, [
    CodeLoader.screen(RepeatCardDef, async () => new RepeatCardCode()),
    CodeLoader.screen(AsideDef, async () => new AsideCode()),
  ]),
]);

/** Сервис под рукой теста: молчит по имени UC, держит дело, считает вызовы. */
const serviceOf = () => {
  const silent = new Set<string>();
  const calls: string[] = [];
  let gate: PromiseWithResolvers<void> | undefined;
  let entered = Promise.withResolvers<void>();
  return {
    silent,
    calls,
    /** Следующее дело ждёт `release`; промис — дело дошло до сервиса. */
    hold: () => {
      gate = Promise.withResolvers<void>();
      entered = Promise.withResolvers<void>();
      return entered.promise;
    },
    release: () => gate?.resolve(),
    arrived: () => {
      entered.resolve();
      return gate?.promise;
    },
  };
};

/** Настоящие сервер UI и хост канала; бэкенд дела — под рукой теста. */
const world = () => {
  const bus = new AwaitingBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const real = new ApiAppDispatch(example.api);
  const service = serviceOf();
  const server = new UiServer<ExampleUser>({
    app,
    set: SetDef,
    dispatch: {
      dispatch: async (request) => {
        const { name } = request.uc;
        service.calls.push(name);
        if (name === CompleteTaskUcDef.name) await service.arrived();
        if (service.silent.has(name)) return err(ErrorDef.serialize(SILENCE));
        // Дела с настоящей задачей тесту не нужно: важно, что сервис ответил.
        if (name === CompleteTaskUcDef.name) return ok({});
        return real.dispatch(request);
      },
    },
    context,
  });
  const host = new PageHost({
    app,
    server,
    tokens: async (token) => (token === 'tA' ? A : undefined),
    callers: example.callers,
    places,
    subjectToWire: exampleSubjectWire.toWire,
    logger: context.logger,
  });
  /** Учебное приложение на том же сервисе: оттуда приходит новая задача. */
  const creator = new PageHost({
    app: ExamplePagesUiAppDef,
    server: new UiServer({
      app: ExamplePagesUiAppDef,
      set: ExampleUiSetDef,
      dispatch: real,
      context,
    }),
    tokens: async () => A,
    callers: example.callers,
    places,
    subjectToWire: exampleSubjectWire.toWire,
    logger: context.logger,
  });
  return { bus, host, creator, service };
};

const connect = async (host: PageServerPort) => {
  const wire = new PageWire(host);
  const connected = await wire.connect('tA');
  if (!connected.ok) throw new Error('connect: отказ');
  return { wire, end: connected.value };
};

let tabs = 0;

const clientOn = (end: ClientEnd) => {
  let requests = 0;
  tabs += 1;
  const own = tabs;
  const clock = new ManualPageClock();
  const client = new PageClient({
    app,
    codes,
    routes,
    end,
    clock,
    observer: new MemoryUiObserver(),
    reviveSubject: exampleSubjectWire.revive,
    requestIds: () => {
      requests += 1;
      return `${own}-${requests}`;
    },
  });
  return { client, clock };
};

const opened = async () => {
  const w = world();
  const { wire, end } = await connect(w.host);
  const { client, clock } = clientOn(end);
  await client.route('/');
  await wire.settled();
  const deeds = () =>
    w.service.calls.filter((name) => name === CompleteTaskUcDef.name).length;
  /** Нажатие, пока дело держится: вызов уже на сервере. */
  const held = async (action: 'complete' | 'plain') => {
    const arrived = w.service.hold();
    const pressing = client.submit('main', action, {});
    await arrived;
    return { pressing };
  };
  return { ...w, wire, end, client, clock, deeds, held };
};

describe('PageClient — повтор безвреден', () => {
  test('сервис молчит: again доезжает через провод, «Проверить» нет, повтор исполняет дело', async () => {
    const t = await opened();
    t.service.silent.add(CompleteTaskUcDef.name);

    const refused = await t.client.submit('main', 'complete', {});
    await t.wire.settled();

    expect(refused).toMatchObject({
      kind: 'refused',
      refusal: { again: true, text: FORM_TEXTS.again },
    });
    expect(t.client.region('main').note).toBe(FORM_TEXTS.again);
    expect(t.client.region('main').check).toBeUndefined();

    t.service.silent.clear();
    const pressed = await t.client.submit('main', 'complete', {});
    await t.wire.settled();

    expect(pressed).toMatchObject({ kind: 'stayed' });
    expect(t.deeds()).toBe(2);
    expect(t.client.region('main').note).toBeUndefined();
  });

  test('обрыв посреди дела: слова как в беседе, после переподключения они же', async () => {
    const t = await opened();
    const { pressing } = await t.held('complete');

    t.end.close();
    await pressing;

    expect(t.client.region('main')).toMatchObject({
      stale: 'offline',
      note: FORM_TEXTS.again,
    });

    t.service.release();
    await t.wire.settled();
    const next = await connect(t.host);
    await t.client.attach(next.end);
    await next.wire.settled();

    expect(t.client.region('main').note).toBe(FORM_TEXTS.again);
    expect(t.client.region('main').check).toBeUndefined();
  });

  test('без repeat обрыв — прежние слова о неизвестности', async () => {
    const t = await opened();
    const { pressing } = await t.held('plain');

    t.end.close();
    await pressing;

    expect(t.client.region('main').note).toContain(PAGE_NOTES.interruptedAct);
    t.service.release();
    await t.wire.settled();
  });

  test('повторы чтения кончились: слов «показаны прежние» нет, пометка и «Обновить» на месте', async () => {
    const t = await opened();
    t.service.silent.add(ListTasksUcDef.name);
    const other = await connect(t.creator);
    const creating = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end: other.end,
      observer: new MemoryUiObserver(),
      reviveSubject: exampleSubjectWire.revive,
    });
    const created = await creating.call(CreateTaskUcDef, { title: 'Новая' });
    expect(created.kind).toBe('done');
    await t.bus.delivered();
    await other.wire.settled();
    await t.wire.settled();
    for (const _ of [1, 2, 3]) {
      t.clock.advance(t.clock.pending()[0] ?? 0);
      // Повтор шлётся не сразу: сначала микрозадачи клиента, потом провод.
      for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
      await t.wire.settled();
    }
    expect(t.client.region('main').note).toBe(PAGE_NOTES.behind);

    t.service.silent.add(CompleteTaskUcDef.name);
    await t.client.submit('main', 'complete', {});
    await t.wire.settled();

    expect(t.client.region('main')).toMatchObject({
      stale: 'behind',
      note: FORM_TEXTS.again,
      catchUp: true,
    });
  });
});

describe('PageClient — повтор безвреден, экран покинут', () => {
  /** Дело начато, человек ушёл на другой экран. */
  const left = async (how: 'silent' | 'broken') => {
    const t = await opened();
    const { pressing } = await t.held('complete');
    await t.client.route('/aside');
    if (how === 'silent') t.service.silent.add(CompleteTaskUcDef.name);
    else t.end.close();
    t.service.release();
    await pressing;
    await t.wire.settled();
    return t.client.leftActs().get();
  };

  test('сервис молчит: только слова again, без «не выполнено»', async () => {
    expect(await left('silent')).toMatchObject([{ text: FORM_TEXTS.again }]);
  });

  test('обрыв: те же слова', async () => {
    expect(await left('broken')).toMatchObject([{ text: FORM_TEXTS.again }]);
  });
});
