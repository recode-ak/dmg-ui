import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  err,
  F,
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
  ExampleApp,
  type ExampleUser,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import {
  type ActionEditing,
  type ActionSteps,
  type AnyUiAppDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  FORM_TEXTS,
  type LoadContext,
  ScreenCode,
  ScreenDef,
  UiAppDef,
} from 'dmg-ui';
import {
  CARD_ID,
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
  LIST_ID,
} from 'dmg-ui/example';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0, UiScene } from 'dmg-ui/testing/fixtures';
import { PAGE_CHANNEL, type PageRouteDef } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { PageClient } from '../src/client/page-client';
import { PAGE_NOTES } from '../src/client/page-client.const';
import { PageText } from '../src/client/page-text';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';
import type { PageServerPort, ServerLink } from '../src/wire/page-wire.types';
import { examplePagesViews } from './text-views/example-pages.views';

// Пути отказа вкладки через провод: снимок одной личности под токеном другой
// упирается в сервер (вызывающий — по токену, чужая задача не отдаётся); сообщение сервера не по схеме отказывает
// ожидающую загрузку, а не вешает вкладку.

const A = testUuid(1);
const B = testUuid(2);
const tmp = useTempDir('dmg-ui-page-refusals-');
const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

const Listed = v.object({
  tasks: v.array(v.object({ uuid: v.string(), title: v.string() })),
});

/** Идентификатор задачи по названию из данных вида `main`: в форму уходит значение варианта, не подпись. */
const taskIdOf = (client: PageClient, title: string): string => {
  const { tasks } = v.parse(Listed, client.region('main').view?.data);
  const task = tasks.find((candidate) => candidate.title === title);
  if (task === undefined) throw new Error(`нет задачи ${title}`);
  return task.uuid;
};

/** Открытые вкладки: ключи отправок двух вкладок одного человека не совпадают. */
let tabs = 0;

/** Вкладка на проводе к `host` по токену. */
const tab = async (
  host: PageServerPort,
  token: string,
  ui: {
    readonly app: AnyUiAppDef;
    readonly codes: AppCodeLoaders;
    readonly routes: readonly PageRouteDef[];
  } = {
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
  },
) => {
  const wire = new PageWire(host);
  const connected = await wire.connect(token);
  if (!connected.ok) throw new Error(`connect(${token}): отказ`);
  let requests = 0;
  tabs += 1;
  const own = tabs;
  const client = new PageClient({
    ...ui,
    end: connected.value,
    observer: new MemoryUiObserver(),
    reviveSubject: exampleSubjectWire.revive,
    requestIds: () => {
      requests += 1;
      return `${token}-${own}-${requests}`;
    },
  });
  return { wire, client, text: new PageText(client, examplePagesViews()) };
};

/** Учебное приложение, сервер UI и хост канала на личностях A и B. */
const world = () => {
  const bus = new AwaitingBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const server = new UiServer({
    app: ExamplePagesUiAppDef,
    set: ExampleUiSetDef,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const tokens = new Map([
    ['tA', A],
    ['tB', B],
  ]);
  const host = new PageHost({
    app: ExamplePagesUiAppDef,
    server,
    tokens: async (token) => tokens.get(token),
    callers: example.callers,
    places,
    subjectToWire: exampleSubjectWire.toWire,
    logger: context.logger,
  });
  return { bus, host };
};

/** Сервер, который на `call` отвечает сообщением не по схеме провода. */
class BrokenServer implements PageServerPort {
  async connect(
    token: string,
    push: (text: string) => void,
  ): Promise<Result<ServerLink, 'refused'>> {
    if (token !== 't') return err('refused');
    push(
      JSON.stringify({
        kind: 'hello',
        context: {
          locale: 'ru-RU',
          timeZone: 'Asia/Oral',
          delegate: false,
          readOnly: false,
        },
      }),
    );
    return ok({
      guest: false,
      receive: async (raw) => {
        if (raw.includes('"kind":"call"')) {
          push(
            JSON.stringify({
              kind: 'result',
              id: 'x'.repeat(257),
              result: ok([]),
            }),
          );
        }
      },
      close: () => {},
    });
  }
}

/**
 * Карточка задачи, где «Выполнить» спрашивает подтверждение: в учебном наборе
 * такого действия с режимом правки нет. Имя — как у учебной карточки.
 */
const ConfirmCardDef = ScreenDef.define({
  name: 'taskCard',
  label: 'Задача',
  description: 'Карточка задачи с подтверждением.',
  params: v.strictObject({ taskId: F.uuid('задачи') }),
  reads: [ListTasksUcDef],
  data: v.object({
    status: v.pipe(v.string(), v.description('Статус')),
    version: v.pipe(v.number(), v.description('Версия')),
  }),
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Отмечает задачу выполненной.',
      uc: CompleteTaskUcDef,
      confirm: { label: 'Выполнить?', description: 'Вернуть нельзя.' },
    },
  },
});

type Confirm = typeof ConfirmCardDef;

class ConfirmCardCode extends ScreenCode<Confirm, ExampleUser> {
  override readonly actions: Partial<ActionSteps<Confirm, ExampleUser>> = {
    complete: {
      command: ({ params, expectedVersion }) => ({
        taskId: params.taskId,
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      }),
      done: ({ params }) => ConfirmCardDef.at(params),
    },
  };

  override async load({
    params,
    read,
  }: LoadContext<Confirm>): Promise<Result<DataOf<Confirm>, DomainError>> {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    const task = listed.value.find(({ uuid }) => uuid === params.taskId);
    if (task === undefined) throw new Error('нет задачи');
    return ok({ status: task.status, version: task.version });
  }

  override editing(
    _name: string,
    data: DataOf<Confirm>,
  ): ActionEditing | undefined {
    return { version: data.version };
  }
}

/** Приложение страниц из одной карточки с подтверждением: вход — на задачу. */
const confirmUi = (taskId: string) => {
  const scene = new UiScene({ screens: [ConfirmCardDef], entries: {} });
  const app = UiAppDef.define({
    name: 'confirmCard',
    label: 'Карточка',
    description: 'Приложение из одной карточки.',
    set: scene.set,
    channel: PAGE_CHANNEL,
    stories: [],
    entries: { start: UiScene.entry(ConfirmCardDef, { taskId }) },
  });
  const codes = AppCodeLoaders.of(app, [
    CodeLoaders.of(scene.module, [
      CodeLoader.screen(ConfirmCardDef, async () => new ConfirmCardCode()),
    ]),
  ]);
  return { app, codes, routes: [] };
};

describe('PageClient — пути отказа через провод', () => {
  test('снимок вкладки A под токеном B: карточка задачи A — отказ сервера, данных A на странице нет', async () => {
    const w = world();
    const a = await tab(w.host, 'tA');
    await a.client.route('/');
    await a.client.submit('main', 'create', { title: 'Секрет' });
    await w.bus.delivered();
    await a.wire.settled();
    await a.client.submit('main', 'open', {
      taskId: taskIdOf(a.client, 'Секрет'),
    });
    expect(a.client.region('side').view?.screen).toBe(CARD_ID);
    const snapshot = JSON.parse(JSON.stringify(a.client.snapshot()));
    const b = await tab(w.host, 'tB');

    await b.client.resume(snapshot);

    expect(b.client.region('main').view?.screen).toBe(LIST_ID);
    const side = b.client.region('side').view;
    expect(side).toMatchObject({ screen: CARD_ID, status: 'refused' });
    expect(side?.data).toBeUndefined();
    expect(b.text.page()).not.toContain('Секрет');
  });

  test('ответ сервера не по схеме — загрузка отказана, а не висит; settled бросает', async () => {
    const wire = new PageWire(new BrokenServer());
    const connected = await wire.connect('t');
    if (!connected.ok) throw new Error('connect: отказ');
    const client = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end: connected.value,
      observer: new MemoryUiObserver(),
    });

    await client.route('/');

    expect(client.region('main').view).toMatchObject({
      screen: LIST_ID,
      status: 'refused',
      refusal: { code: 'SERVER_INTERNAL' },
    });
    expect(
      await wire.settled().then(
        () => 'тихо',
        () => 'бросил',
      ),
    ).toBe('бросил');
  });
});

describe('PageClient — отказ input, затем конфликт версии: настоящий сервер', () => {
  // «Выполнить» карточки — единственное действие набора, версию которого
  // сверяет домен; «Назначить» версию записи растит.
  /** Карточка задачи в двух вкладках одного человека. */
  const cards = async () => {
    const w = world();
    const seed = await tab(w.host, 'tA');
    await seed.client.route('/');
    await seed.client.submit('main', 'create', { title: 'Оплата' });
    await seed.client.submit('main', 'create', { title: 'Прочее' });
    await seed.wire.settled();
    const taskId = taskIdOf(seed.client, 'Оплата');
    const otherTask = taskIdOf(seed.client, 'Прочее');
    const open = async () => {
      const t = await tab(w.host, 'tA');
      await t.client.route('/');
      await t.wire.settled();
      await t.client.submit('main', 'open', { taskId });
      await t.wire.settled();
      return t;
    };
    const first = await open();
    const other = await open();
    const side = () => first.client.region('side');
    /** Версия записи, которую показывает первая вкладка, — база правки. */
    const seen = (): number => {
      const action = side().view?.actions.find((a) => a.name === 'complete');
      const version = action?.editing?.version;
      if (version === undefined) throw new Error('нет версии правки');
      return version;
    };
    const press = async (requestId: string, expectedVersion = seen()) => {
      const outcome = await first.client.submit(
        'side',
        'complete',
        {},
        undefined,
        { requestId, expectedVersion },
      );
      await first.wire.settled();
      return outcome;
    };
    /** Правка из другой вкладки: версия записи растёт, первая о ней не узнаёт. */
    const assign = async (assigneeId: string) => {
      const outcome = await other.client.submit('side', 'assign', {
        assigneeId,
      });
      await other.wire.settled();
      expect(outcome).toMatchObject({ kind: 'stayed' });
    };
    /** Под тем же ключом уже прошёл другой вход, а версия записи ушла вперёд. */
    const conflicted = async () => {
      const taken = await other.client.call(
        CompleteTaskUcDef,
        { taskId: otherTask },
        { requestId: 'key-taken' },
      );
      expect(taken.kind).toBe('done');
      await assign(B);
      expect(await press('key-taken')).toMatchObject({
        kind: 'refused',
        refusal: { code: CoreErrors.REQUEST_CONFLICT.code, reason: 'input' },
      });
      expect(side().note).toBe(`«Выполнить». ${FORM_TEXTS.superseded}`);
    };
    /** Вкладка с вопросом перед «Выполнить» на той же задаче. */
    const asking = async () => {
      const t = await tab(w.host, 'tA', confirmUi(taskId));
      await t.client.route('/');
      await t.wire.settled();
      return t;
    };
    return { side, assign, press, conflicted, first, asking };
  };

  test('чужая правка после открытия: кнопка без полей — VERSION_CONFLICT, запись прежняя', async () => {
    const { side, assign, first } = await cards();
    await assign(B);

    const outcome = await first.client.submit('side', 'complete', {});
    await first.wire.settled();

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.VERSION_CONFLICT.code },
    });
    expect(side().view?.data).toMatchObject({ status: 'open' });
    // Вводить у кнопки было нечего: слова зовут повторить.
    expect(side().note).toBe(`«Выполнить». ${PAGE_NOTES.unsavedFresh}`);

    await first.client.submit('side', 'complete', {});
    await first.wire.settled();

    expect(side().view?.data).toMatchObject({ status: 'done' });
  });

  test('чужая правка, пока стоит вопрос: «Да» — VERSION_CONFLICT, запись прежняя', async () => {
    const { assign, asking } = await cards();
    const t = await asking();
    const asked = await t.client.submit('main', 'complete', {});
    await assign(B);

    const outcome = await t.client.confirm('main');
    await t.wire.settled();

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.VERSION_CONFLICT.code },
    });
    expect(t.client.region('main').view?.data).toMatchObject({
      status: 'open',
    });
  });

  test('после перечитывания вкладка видит новую версию: второе нажатие пишет', async () => {
    const { side, press, conflicted } = await cards();
    await conflicted();

    const again = await press('key-again');

    expect(again).not.toMatchObject({ kind: 'refused' });
    expect(side().view?.data).toMatchObject({ status: 'done' });
  });

  test('чужая правка после перечитывания — второе нажатие получает VERSION_CONFLICT', async () => {
    const { side, assign, press, conflicted } = await cards();
    await conflicted();
    await assign(A);

    expect(await press('key-again')).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.VERSION_CONFLICT.code },
    });
    expect(side().view?.data).toMatchObject({ status: 'open' });
  });
});
