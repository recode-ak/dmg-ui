import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError, ErrorDef, err } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CreateTaskUcDef,
  ExampleApp,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
} from 'dmg-ui/example';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { PageClient } from '../src/client/page-client';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';
import { ManualPageClock } from './manual-page-clock';

// Сигнал перечитывания, а чтение не ответило, — через провод и настоящий
// сервер UI: прежний экран стоит, подписка жива, вкладка догоняет сама, по
// сигналу и по нажатию.

const A = testUuid(1);
const BEHIND = 'Обновить не получилось — показано то, что было.';
const tmp = useTempDir('dmg-ui-page-silent-');
const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'isOwner',
  denyMessage: 'Нет',
});
const Listed = v.object({ tasks: v.array(v.object({ title: v.string() })) });

/** Две вкладки одного человека; чтение списка можно оборвать отказом. */
const scene = async () => {
  const bus = new AwaitingBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const api = new ApiAppDispatch(example.api);
  let failure: DomainError | undefined;
  const server = new UiServer({
    app: ExamplePagesUiAppDef,
    set: ExampleUiSetDef,
    dispatch: {
      dispatch: async (call: Parameters<typeof api.dispatch>[0]) =>
        failure !== undefined && call.uc.name === ListTasksUcDef.name
          ? err(ErrorDef.serialize(failure))
          : api.dispatch(call),
    },
    context,
  });
  const host = new PageHost({
    app: ExamplePagesUiAppDef,
    server,
    tokens: async () => A,
    callers: example.callers,
    places,
    subjectToWire: exampleSubjectWire.toWire,
    logger: context.logger,
  });
  let requests = 0;
  const tab = async () => {
    const clock = new ManualPageClock();
    const wire = new PageWire(host);
    const connected = await wire.connect('t');
    if (!connected.ok) throw new Error('connect: отказ');
    const client = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end: connected.value,
      observer: new MemoryUiObserver(),
      reviveSubject: exampleSubjectWire.revive,
      clock,
      requestIds: () => `r-${++requests}`,
    });
    await client.route('/');
    await wire.settled();
    return { wire, client, clock };
  };
  const first = await tab();
  const other = await tab();
  const rest = async () => {
    await bus.delivered();
    for (let turn = 0; turn < 3; turn += 1) {
      await first.wire.settled();
      await Bun.sleep(0);
    }
  };
  const main = () => first.client.region('main');
  return {
    ...first,
    rest,
    main,
    titles: () =>
      v.parse(Listed, main().view?.data).tasks.map((task) => task.title),
    fail: (error: DomainError | undefined) => {
      failure = error;
    },
    /** Задача из другой вкладки: первой приходит сигнал. */
    add: async (title: string) => {
      await other.client.call(CreateTaskUcDef, { title });
      await rest();
    },
    /** Срок ближайшего повтора вышел. */
    tick: async () => {
      const [ms] = first.clock.pending();
      if (ms === undefined) return false;
      first.clock.advance(ms);
      await rest();
      return true;
    },
  };
};

const silent = async () => {
  const s = await scene();
  await s.add('Первая');
  s.fail(SILENCE);
  await s.add('Вторая');
  return s;
};

describe('Страница: сигнал, а чтение не ответило', () => {
  test('пока идут повторы: экран прежний, пометка без слов, действия живы', async () => {
    const s = await silent();

    expect(s.main()).toMatchObject({
      status: 'ready',
      refreshing: false,
      stale: 'behind',
    });
    expect(s.titles()).toEqual(['Первая']);
    expect(s.main().note).toBeUndefined();
    expect(s.main().catchUp).toBeUndefined();
    expect(s.main().failed).toBeUndefined();
  });

  test('сервис поднялся, пришёл сигнал — свежие данные, заметки нет', async () => {
    const s = await silent();
    s.fail(undefined);

    await s.add('Третья');

    // Список показывает по две задачи.
    expect(s.titles()).toEqual(['Первая', 'Вторая']);
    expect(s.main().note).toBeUndefined();
    expect(s.main().stale).toBeUndefined();
  });

  test('сигнала больше нет: вкладка догоняет сама', async () => {
    const s = await silent();
    s.fail(undefined);

    await s.tick();

    expect(s.titles()).toEqual(['Первая', 'Вторая']);
    expect(s.main().note).toBeUndefined();
  });

  test('повторы кончились: заметка стоит, «Обновить» догоняет', async () => {
    const s = await silent();
    let ticks = 0;
    while (await s.tick()) ticks += 1;
    expect(ticks).toBe(3);
    expect(s.main()).toMatchObject({
      stale: 'behind',
      note: BEHIND,
      catchUp: true,
    });
    expect(s.main().check).toBeUndefined();

    await s.client.check('main');
    expect(s.main()).toMatchObject({
      status: 'ready',
      refreshing: false,
      note: BEHIND,
      catchUp: true,
    });

    s.fail(undefined);
    await s.client.check('main');
    expect(s.titles()).toEqual(['Первая', 'Вторая']);
    expect(s.main().note).toBeUndefined();
    expect(s.main().stale).toBeUndefined();
    expect(s.main().catchUp).toBeUndefined();
  });

  test('определённый отказ встаёт вместо экрана', async () => {
    const s = await silent();
    s.fail(DENIED);

    await s.add('Третья');

    expect(s.main()).toMatchObject({
      status: 'refused',
      view: { refusal: { code: 'ACCESS_DENIED' } },
    });
    expect(s.main().note).toBeUndefined();
  });

  test('действие на несвежем экране сначала догоняет: данные другие — не выполнено', async () => {
    const s = await silent();
    s.fail(undefined);

    const outcome = await s.client.submit('main', 'create', {
      title: 'Своя',
    });
    await s.rest();

    expect(outcome.kind).toBe('stale');
    expect(s.titles()).toEqual(['Первая', 'Вторая']);
    expect(s.main().note).toBe(
      '«Создать задачу». Не получилось: здесь уже что-то изменилось. Вот как сейчас — повтори, если ещё нужно.',
    );

    const again = await s.client.submit('main', 'create', { title: 'Своя' });
    await s.rest();
    expect(again.kind).toBe('exited');
    expect(s.main().note).toBe('Задача создана');
  });

  test('чтение снова молчит: действие идёт как есть', async () => {
    const s = await silent();

    const outcome = await s.client.submit('main', 'create', {
      title: 'Своя',
    });
    await s.rest();

    expect(outcome.kind).toBe('exited');
    expect(s.main().note).toBe('Задача создана');
  });

  test('область закрыта переходом — повтора нет', async () => {
    const s = await silent();
    expect(s.clock.pending()).toHaveLength(1);

    s.fail(undefined);
    await s.client.route('/');

    expect(s.clock.pending()).toEqual([]);
  });
});
