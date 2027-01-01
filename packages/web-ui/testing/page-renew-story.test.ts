import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok, UserCaller } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import type { UiFault } from 'dmg-ui';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
} from 'dmg-ui/example';
import { ApiAppDispatch, type UcDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { PageClient } from '../src/client/page-client';
import {
  PAGE_FAULTS,
  PAGE_NOTES,
  RENEW_WAIT_MS,
} from '../src/client/page-client.const';
import type { PageSession } from '../src/client/page-client.types';
import { PageHost } from '../src/server/page-host';
import { PageFormSets } from '../src/view/page-form-sets';
import { PageWire } from '../src/wire/page-wire';
import { ManualPageClock } from './manual-page-clock';

// Смена прав на открытой вкладке (D-UI-239): настоящие `PageHost`, провод в
// памяти и `PageClient`; срок — ручные часы, операции удерживает тест.

const A = testUuid(1);
const tmp = useTempDir('dmg-ui-page-renew-');

/** Сколько ждать условия: запас на нагруженную машину. */
const UNTIL_MS = 5_000;

/**
 * Прокрутить провод и файловые операции, пока не выполнится условие. Предел —
 * по времени, а не по числу ходов: чтение файла под нагрузкой занимает тысячи
 * ходов цикла.
 */
const until = async (done: () => boolean): Promise<void> => {
  const deadline = performance.now() + UNTIL_MS;
  while (!done()) {
    if (performance.now() > deadline) throw new Error('условие не наступило');
    await new Promise((resolve) => setImmediate(resolve));
  }
};

/** Прокрутить всё, что может пройти без помощи теста. */
const drain = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const world = () => {
  const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const api = new ApiAppDispatch(example.api);
  const rights = { admin: false, denied: false };
  /** Начатые операции по именам и удержанные из них. */
  const started: string[] = [];
  const gates = new Map<string, PromiseWithResolvers<void>>();
  const dispatch: UcDispatch<ExampleUser> = {
    dispatch: async (request) => {
      started.push(request.uc.name);
      await gates.get(request.uc.name)?.promise;
      if (rights.denied && request.uc.name === 'listTasks') {
        return err(
          ErrorDef.serialize(
            CoreErrors.ACCESS_DENIED.make({
              rule: 'canSee',
              denyMessage: 'Список закрыт.',
            }),
          ),
        );
      }
      return api.dispatch(request);
    },
  };
  const host = new PageHost<ExampleUser>({
    app: ExamplePagesUiAppDef,
    server: new UiServer({
      app: ExamplePagesUiAppDef,
      set: ExampleUiSetDef,
      dispatch,
      context,
    }),
    tokens: async () => A,
    callers: {
      resolve: async (uuid) =>
        ok(
          new UserCaller<ExampleUser>({
            uuid,
            hasRole: (role) => role === 'admin' && rights.admin,
          }),
        ),
    },
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    subjectToWire: exampleSubjectWire.toWire,
    logger: context.logger,
  });

  return {
    rights,
    started,
    host,
    count: (uc: string) => started.filter((name) => name === uc).length,
    hold: (uc: string) => gates.set(uc, Promise.withResolvers<void>()),
    release: (uc: string) => {
      gates.get(uc)?.resolve();
      gates.delete(uc);
    },
  };
};

type World = ReturnType<typeof world>;

const rolesOf = (session: PageSession): unknown =>
  (session.context.subject as { roles: string[] } | undefined)?.roles ??
  'без субъекта';

/** Вкладка со списком задач в `main`. */
const tab = async (
  w: World,
  revive: (raw: unknown) => ExampleUser = exampleSubjectWire.revive,
) => {
  const wire = new PageWire(w.host);
  const connected = await wire.connect('tA');
  if (!connected.ok) throw new Error('ожидалось соединение');
  const clock = new ManualPageClock();
  const faults: UiFault[] = [];
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end: connected.value,
    observer: new MemoryUiObserver(),
    clock,
    reviveSubject: revive,
    faults: (fault) => {
      faults.push(fault);
    },
  });
  const sessions: PageSession[] = [];
  client.session().subscribe((session) => sessions.push(session));
  await client.route('/');
  await wire.settled();
  const main = () => client.region('main');
  const view = () => {
    const state = main();
    if (state.status !== 'ready' || state.view === undefined) {
      throw new Error(`область: ${state.status}`);
    }
    return state.view;
  };
  const renewed = async () => {
    await w.host.renew(A);
    await drain();
  };
  return {
    wire,
    end: connected.value,
    client,
    clock,
    faults,
    sessions,
    main,
    view,
    renewed,
  };
};

type Tab = Awaited<ReturnType<typeof tab>>;

/** Одна задача, отмеченная и спрошенная к выполнению. */
const asked = async (t: Tab) => {
  await t.client.submit('main', 'create', { title: 'Хлеб' });
  await t.wire.settled();
  const { tasks } = t.view().data as { tasks: { uuid: string }[] };
  await t.client.local('main', 'toggle', { taskId: tasks[0]?.uuid });
  const outcome = await t.client.submit('main', 'completeSelected', {});
  expect(outcome).toMatchObject({ kind: 'confirm' });
};

describe('PageClient: права сменились', () => {
  test('контекст меняется, область перечитана, связь не рвётся', async () => {
    const w = world();
    const t = await tab(w);
    const reads = w.count('listTasks');

    w.rights.admin = true;
    await t.renewed();
    await t.wire.settled();

    expect(rolesOf(t.client.session().get())).toEqual(['admin']);
    expect(t.client.session().get().link).toBe('online');
    expect(w.count('listTasks')).toBe(reads + 1);
    expect(t.main()).toMatchObject({ status: 'ready', refreshing: false });
    expect(t.main().stale).toBeUndefined();
  });

  test('команда в пути: сначала её исход, потом права; заметка исхода осталась', async () => {
    const w = world();
    const t = await tab(w);
    await asked(t);
    w.hold('completeTasks');
    const confirmed = t.client.confirm('main');
    await until(() => w.count('completeTasks') === 1);
    const reads = w.count('listTasks');

    w.rights.admin = true;
    await t.renewed();

    expect(rolesOf(t.client.session().get())).toEqual([]);
    expect(w.count('listTasks')).toBe(reads);
    w.release('completeTasks');
    expect(await confirmed).toMatchObject({ kind: 'stayed' });
    await t.wire.settled();
    expect(rolesOf(t.client.session().get())).toEqual(['admin']);
    expect(t.main().note).toBe('Выполнено задач: 1.');
  });

  test('renew во время открытия: экран перечитан с новым контекстом без «без связи»', async () => {
    const w = world();
    const t = await tab(w);
    w.hold('listTasks');
    const reads = w.count('listTasks');
    const stale: unknown[] = [];
    t.client.source('main').subscribe((state) => stale.push(state.stale));
    const opening = t.client.route('/');
    await until(() => w.count('listTasks') === reads + 1);

    w.rights.admin = true;
    await t.renewed();
    w.release('listTasks');
    await opening;
    await t.wire.settled();

    expect(w.count('listTasks')).toBe(reads + 2);
    expect(stale.filter((s) => s !== undefined)).toEqual([]);
    expect(t.main()).toMatchObject({ status: 'ready', refreshing: false });
  });

  test('выбор и ревизия прежние; вопрос снят, выбранное цело', async () => {
    const w = world();
    const t = await tab(w);
    await asked(t);
    const before = t.view();
    expect(t.main().confirm).toBeDefined();
    const forms = new PageFormSets(ExampleUiSetDef);
    const plan = () =>
      forms.of(t.main()).forms.find((form) => form.name === 'plan');
    const typed = plan();
    typed?.form?.enter('title', 'Набранное');

    w.rights.admin = true;
    await t.renewed();
    await t.wire.settled();

    expect(t.main().confirm).toBeUndefined();
    expect(plan()?.key).toBe(typed?.key);
    expect(plan()?.form).toBe(typed?.form);
    expect(t.view().state).toEqual(before.state);
    expect(t.view().state).toMatchObject({ selected: [expect.any(String)] });
  });

  test('замечания формы остаются', async () => {
    const w = world();
    const t = await tab(w);
    await t.client.submit('main', 'create', { title: '' });
    const { issues } = t.main();
    expect(issues).not.toEqual([]);

    w.rights.admin = true;
    await t.renewed();
    await t.wire.settled();

    expect(t.main().issues).toEqual(issues);
  });

  test('закрытый экран открылся, открытый получил отказ; адрес тот же', async () => {
    const w = world();
    w.rights.denied = true;
    const t = await tab(w);
    const address = t.main().address;
    expect(t.main().status).toBe('refused');

    w.rights.denied = false;
    await t.renewed();
    await t.wire.settled();
    expect(t.main()).toMatchObject({ status: 'ready', address });

    w.rights.denied = true;
    await t.renewed();
    await t.wire.settled();
    expect(t.main()).toMatchObject({ status: 'refused', address });
  });

  test('обрыв посреди ожидания: прежний контекст не применён, после attach — одно перечитывание', async () => {
    const w = world();
    const t = await tab(w);
    w.hold('createTask');
    const creating = t.client.submit('main', 'create', { title: 'Хлеб' });
    await until(() => w.count('createTask') === 1);
    w.rights.admin = true;
    await t.renewed();

    t.end.close();
    w.release('createTask');
    await creating;
    await t.wire.settled();

    expect(rolesOf(t.client.session().get())).toEqual([]);
    expect(t.client.session().get().link).toBe('offline');
    expect(t.clock.pending()).not.toContain(RENEW_WAIT_MS);
    const reads = w.count('listTasks');
    const next = new PageWire(w.host);
    const connected = await next.connect('tA');
    if (!connected.ok) throw new Error('ожидалось соединение');
    await t.client.attach(connected.value);
    await next.settled();

    expect(w.count('listTasks')).toBe(reads + 1);
    expect(rolesOf(t.client.session().get())).toEqual(['admin']);
  });

  test('команда без ответа 10 с: права сменены, исход встаёт, когда придёт', async () => {
    const w = world();
    const t = await tab(w);
    w.hold('createTask');
    const creating = t.client.submit('main', 'create', { title: 'Хлеб' });
    await until(() => w.count('createTask') === 1);
    w.rights.admin = true;
    await t.renewed();
    await until(() => t.clock.pending().includes(RENEW_WAIT_MS));
    t.clock.advance(RENEW_WAIT_MS - 1);
    await drain();
    expect(rolesOf(t.client.session().get())).toEqual([]);

    t.clock.advance(1);
    await until(() => t.main().note !== undefined);

    expect(rolesOf(t.client.session().get())).toEqual(['admin']);
    expect(t.main()).toMatchObject({
      status: 'ready',
      note: PAGE_NOTES.pending,
    });
    w.release('createTask');
    expect(await creating).toMatchObject({ kind: 'exited' });
    await t.wire.settled();
    expect(t.main().note).toBe('Задача создана');
  });

  test('действие, начатое во время перечитывания, не теряет исход', async () => {
    const w = world();
    const t = await tab(w);
    await asked(t);
    w.hold('listTasks');
    const reads = w.count('listTasks');
    w.rights.admin = true;
    await t.renewed();
    await until(() => w.count('listTasks') === reads + 1);
    w.hold('completeTasks');
    const completing = t.client.confirm('main');
    await until(() => w.count('completeTasks') === 1);

    w.release('listTasks');
    await drain();
    w.release('completeTasks');
    expect(await completing).toMatchObject({ kind: 'stayed' });
    await t.wire.settled();

    expect(t.main().note).toBe('Выполнено задач: 1.');
    expect(t.view().data).toMatchObject({ tasks: [{ status: 'done' }] });
    expect(t.main()).toMatchObject({ status: 'ready', refreshing: false });
  });

  test('два context во время ожидания — последний, перечитывание одно', async () => {
    const w = world();
    const t = await tab(w);
    w.hold('createTask');
    const creating = t.client.submit('main', 'create', { title: 'Хлеб' });
    await until(() => w.count('createTask') === 1);
    const reads = w.count('listTasks');
    w.rights.admin = true;
    await t.renewed();
    w.rights.admin = false;
    await t.renewed();
    w.rights.admin = true;
    await t.renewed();
    const contexts = () => t.sessions.length;
    const before = contexts();

    w.release('createTask');
    await creating;
    await t.wire.settled();

    expect(contexts()).toBe(before + 1);
    expect(rolesOf(t.client.session().get())).toEqual(['admin']);
    // Чтение после команды и одно перечитывание по правам.
    expect(w.count('listTasks')).toBe(reads + 2);
  });

  test('субъект не восстановлен — контекст без него и запись в faults', async () => {
    const w = world();
    const t = await tab(w, (raw) => {
      const user = exampleSubjectWire.revive(raw);
      if (user.hasRole('admin')) throw new Error('страж');
      return user;
    });

    w.rights.admin = true;
    await t.renewed();
    await t.wire.settled();

    expect(rolesOf(t.client.session().get())).toBe('без субъекта');
    expect(t.faults.map((f) => (f.error as Error).message)).toEqual([
      PAGE_FAULTS.subject,
    ]);
    expect(t.main().status).toBe('ready');
  });

  test('session(): обрыв, attach и context — по одному оповещению; то же — ни одного', async () => {
    const w = world();
    const t = await tab(w);
    expect(t.sessions).toHaveLength(1);

    await t.renewed();
    await t.wire.settled();
    expect(t.sessions).toHaveLength(1);

    w.rights.admin = true;
    await t.renewed();
    await t.wire.settled();
    expect(t.sessions).toHaveLength(2);

    t.end.close();
    expect(t.sessions.map((s) => s.link).at(-1)).toBe('offline');
    expect(t.sessions).toHaveLength(3);

    const next = new PageWire(w.host);
    const connected = await next.connect('tA');
    if (!connected.ok) throw new Error('ожидалось соединение');
    await t.client.attach(connected.value);
    await next.settled();
    expect(t.sessions).toHaveLength(4);
  });
});
