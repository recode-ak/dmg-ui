import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  ErrorText,
  err,
  F,
  ok,
  type Result,
  type SerializedResult,
} from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionOutcome,
  type ActionSteps,
  type AnyScreenDef,
  type AnyUiSetDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  FORM_TEXTS,
  type InstanceView,
  type LoadContext,
  ScreenCode,
  ScreenDef,
  type UcCall,
  UiAppDef,
  type UiFault,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  ASSIGNED_ID,
  AssignedTasksScreenDef,
  CARD_ID,
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  FinishTasksStoryDef,
  FollowAssignedStoryDef,
  LIST_ID,
  MainMenuScreenDef,
  PlanTasksStoryDef,
  StartWorkStoryDef,
  TASK_A,
  TASK_B,
  TaskCardScreenDef,
  TaskListScreenCode,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { ManualPageClock, MemoryPageHistory } from '../../testing';
import { examplePagesViews } from '../../testing/text-views/example-pages.views';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageFormSent } from '../view/page-form-sent';
import { PageFormSets } from '../view/page-form-sets';
import type { PageViewState } from '../view/page-view-state.types';
import type {
  ClientMessage as ClientMsg,
  HelloContext,
  ServerMessage as ServerMsg,
} from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import { PageClient } from './page-client';
import {
  INBOX_LIMIT,
  PAGE_DEFECTS,
  PAGE_FAULTS,
  PAGE_NOTES,
  RENEW_WAIT_MS,
  SEEN_TTL_MS,
} from './page-client.const';
import type {
  PageClientSpec,
  PageInboxEntry,
  PagePlacement,
  PageRegionName,
  PageSlotJson,
} from './page-client.types';
import type { PageHistoryPort } from './page-history.types';
import { PageHistoryRecord } from './page-history-record';
import { PageText } from './page-text';

// Клиентская половина страничного канала: три области (`main`, `side`,
// `modal`), политики исходов, входящие, снимок, состояния области, обрыв и смена
// конца. Сервер — заглушка конца провода: отвечает на `call` по имени UC,
// умеет сам прислать сообщение и оборваться. Ответы — микрозадачи, `flush()`
// отдаёт их без таймеров (TST-04); удержанный UC отвечает по `release`;
// время отсева — подставные часы. Текст страницы — у `PageText`, состояния —
// журнал `source(region).subscribe`.

const TASK_C = testUuid(3);
const SUBJECT_ID = testUuid(1);
const AT = Date.UTC(2026, 0, 1);

/** Строка выхода query UC — state задачи (D-UI-93): клиент считает по ней Policy и правила. */
const stateOf = (uuid: string, title: string, status: 'open' | 'done') => ({
  uuid,
  createdAt: AT,
  updatedAt: AT,
  version: 1,
  ownerId: SUBJECT_ID,
  title,
  status,
});

/** Задачи вызывающего: две открытые и выполненная — предел открытых не достигнут. */
const TASKS = [
  stateOf(TASK_A, 'Хлеб', 'open'),
  stateOf(TASK_B, 'Молоко', 'open'),
  stateOf(TASK_C, 'Сыр', 'done'),
];
const LIST = { screen: LIST_ID, params: { page: 0 } };
const ASSIGNED = { screen: ASSIGNED_ID, params: {} };
/** Субъект из `hello` — JSON проекта: `{ uuid, roles }`; владелец `TASKS`. */
const SUBJECT_WIRE = { uuid: SUBJECT_ID, roles: [] as string[] };
const CONTEXT = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
  subject: SUBJECT_WIRE,
};

const SubjectWire = v.strictObject({
  uuid: v.string(),
  roles: v.array(v.string()),
});

/** Восстановление субъекта проекта из JSON `hello`: `{ uuid, hasRole }`. */
const reviveSubject = (raw: unknown) => {
  const wire = v.parse(SubjectWire, raw);
  return {
    uuid: wire.uuid,
    hasRole: (role: string) => wire.roles.includes(role),
  };
};

type Answer = SerializedResult | ((call: unknown) => SerializedResult);

/**
 * Конец провода клиента: журнал отправленного, ответы по имени UC, сообщения
 * сервера и обрыв. После обрыва отправленное — в `afterBreak`, без ответов.
 */
class StubEnd implements ClientEnd {
  readonly sent: ClientMsg[] = [];
  /** Отправленное после обрыва: клиенту слать некуда — журнал должен быть пуст. */
  readonly afterBreak: ClientMsg[] = [];
  /** Сколько раз конец оборвался — не больше одного. */
  breaks = 0;
  private readonly handlers: ((message: ServerMsg) => Promise<void> | void)[] =
    [];
  private readonly breakHandlers: ((error: Error) => void)[] = [];
  private readonly answers = new Map<string, Answer>();
  /** Удержанные UC: ответы ждут `release`. */
  private readonly held = new Map<string, (() => void)[]>();

  constructor(readonly context: HelloContext = CONTEXT) {}

  answer(uc: string, result: Answer): this {
    this.answers.set(uc, result);
    return this;
  }

  /** Ответы на `uc` придут только по `release(uc)`. */
  hold(uc: string): this {
    this.held.set(uc, []);
    return this;
  }

  /** Отдаёт удержанные ответы на `uc` по порядку вызовов. */
  release(uc: string): void {
    const queue = this.held.get(uc) ?? [];
    this.held.delete(uc);
    for (const reply of queue) reply();
  }

  /** Отдаёт только первый удержанный ответ на `uc`; остальные ждут дальше. */
  releaseFirst(uc: string): void {
    this.held.get(uc)?.shift()?.();
  }

  /** Отдаёт только последний удержанный ответ: чтения отвечают не по порядку. */
  releaseLast(uc: string): void {
    this.held.get(uc)?.pop()?.();
  }

  onMessage(handler: (message: ServerMsg) => Promise<void> | void): void {
    this.handlers.push(handler);
  }

  onBreak(handler: (error: Error) => void): void {
    this.breakHandlers.push(handler);
  }

  /** Обрыв со стороны сервера: обработчики обрыва — один раз. */
  drop(error = new Error('StubEnd: связь оборвалась')): void {
    if (this.breaks > 0) return;
    this.breaks += 1;
    for (const handler of [...this.breakHandlers]) handler(error);
  }

  send(message: ClientMsg): void {
    if (this.breaks > 0) {
      this.afterBreak.push(message);
      return;
    }
    this.sent.push(message);
    if (message.kind !== 'call') return;
    const answer = this.answers.get(message.call.uc);
    if (answer === undefined) {
      throw new Error(`StubEnd: нет ответа на ${message.call.uc}`);
    }
    const reply = () =>
      this.emit({
        kind: 'result',
        id: message.id,
        result: typeof answer === 'function' ? answer(message.call) : answer,
      });
    const queue = this.held.get(message.call.uc);
    if (queue === undefined) Promise.resolve().then(reply);
    else queue.push(reply);
  }

  /** Закрытие клиентом — тоже обрыв, один раз. */
  close(): void {
    this.drop(new Error('StubEnd: соединение закрыто'));
  }

  emit(message: ServerMsg): void {
    for (const handler of this.handlers) handler(message);
  }

  /** Сообщение обработчикам; промис — их промисы, как их ждёт провод в памяти. */
  async deliver(message: ServerMsg): Promise<void> {
    await Promise.all(this.handlers.map((handler) => handler(message)));
  }

  /** Отдаёт все ответы заглушки и реакции клиента на них. */
  async flush(): Promise<void> {
    for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
  }

  /** Отправленные вызовы UC. */
  calls() {
    return this.sent.flatMap((m) => (m.kind === 'call' ? [m.call] : []));
  }

  names(): string[] {
    return this.calls().map((call) => call.uc);
  }

  watches(): string[] {
    return this.sent.flatMap((m) => (m.kind === 'watch' ? [m.watch] : []));
  }

  unwatches(): string[] {
    return this.sent.flatMap((m) => (m.kind === 'unwatch' ? [m.watch] : []));
  }
}

const denied = CoreErrors.ACCESS_DENIED.make({
  rule: 'canManageAll',
  denyMessage: 'Выполнять задачи может только владелец.',
});

const tab = (
  end = new StubEnd().answer('listTasks', ok(TASKS)),
  codes = exampleCodes({}, ExamplePagesUiAppDef),
  placements?: readonly PagePlacement[],
  history?: PageHistoryPort,
) => {
  let requests = 0;
  const observer = new MemoryUiObserver();
  const faults: UiFault[] = [];
  const clock = new ManualPageClock();
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes,
    routes: examplePagesRoutes,
    end,
    observer,
    clock,
    reviveSubject,
    faults: (fault) => {
      faults.push(fault);
    },
    requestIds: () => {
      requests += 1;
      return `r-${requests}`;
    },
    ...(placements === undefined ? {} : { placements }),
    ...(history === undefined ? {} : { history }),
  });
  const text = new PageText(client, examplePagesViews());
  return { client, end, observer, faults, text, clock };
};

/** Слова о деле: впереди его имя — «кнопка — строка». */
const rowsSaid = (client: PageClient) =>
  client
    .leftActs()
    .get()
    .map((act) => act.text);
const about = (deed: string, words: string) => `«${deed}». ${words}`;
const CREATE = 'Создать задачу';
const COMPLETE = '✅ Выполнить — Хлеб';
const REGISTER = 'Зарегистрировать';

/** Отказ второго действия рядом с сомнением о первом. */
const DENIED_EARLIER = `${ErrorText.of(denied).summary} ${about(CREATE, PAGE_NOTES.earlierPress)}`;
/** То же, когда отказ — у другого дела. */
const DENIED_OTHER = `${ErrorText.of(denied).summary} ${about(CREATE, PAGE_NOTES.unconfirmed)}`;

/** Вкладка со списком в `main`. */
const listed = async (end?: StubEnd) => {
  const t = tab(end);
  await t.client.route('/');
  return t;
};

/** Код экранов, загрузку которого можно сломать: `broken` — экран `id` не грузится. */
const breakable = () => {
  const codes = exampleCodes({}, ExamplePagesUiAppDef);
  const screen = codes.screen.bind(codes);
  const broken = new Set<string>();
  codes.screen = (def) =>
    broken.has(def.name)
      ? Promise.reject(new Error(`код ${def.name} не загрузился`))
      : screen(def);
  return { codes, broken };
};

/** Код экранов, загрузка которого ждёт `release()`: все экраны разом. */
const holdable = () => {
  const codes = exampleCodes({}, ExamplePagesUiAppDef);
  const screen = codes.screen.bind(codes);
  const gate = Promise.withResolvers<void>();
  codes.screen = async (def) => {
    await gate.promise;
    return screen(def);
  };
  return { codes, release: () => gate.resolve() };
};

/**
 * Конец, оборванный раньше подписки: опоздавший `onBreak` зовётся сразу,
 * как у конца сокета.
 */
class BrokenEnd extends StubEnd {
  constructor() {
    super();
    this.drop();
  }

  override onBreak(handler: (error: Error) => void): void {
    handler(new Error('BrokenEnd: связь оборвалась'));
  }
}

/** Сообщение сервера `signal` по подписке `watch` с событием `eventId`. */
const signalOf = (watch: string, eventId: string): ServerMsg => ({
  kind: 'signal',
  watch,
  signal: {
    event: TaskEvents.created.name,
    eventId,
    trace: { cause: { kind: 'event', eventId }, correlationId: eventId },
  },
});

const noteOf = (
  notification: string,
  title: string,
  eventId: string,
): ServerMsg => ({
  kind: 'notification',
  notification,
  data: { title },
  links: [ASSIGNED],
  eventId,
});

/** Журнал состояний области: подписка сразу отдаёт текущее, затем каждое новое. */
const journal = (client: PageClient, region: PageRegionName) => {
  const log: PageViewState[] = [];
  client.source(region).subscribe((state) => {
    log.push(state);
  });
  return log;
};

const statuses = (log: readonly PageViewState[]) =>
  log.map((state) => state.status);

/** Сколько раз в журнале включался признак перечитывания. */
const refreshPeriods = (log: readonly PageViewState[]) =>
  log.filter(
    (state, index) =>
      state.refreshing && !(log[index - 1]?.refreshing ?? false),
  ).length;

/** Id подписки, отправленной на экран `screen`. */
const watchOf = (end: StubEnd, screen: string): string => {
  for (const message of end.sent) {
    if (message.kind === 'watch' && message.address.screen === screen) {
      return message.watch;
    }
  }
  throw new Error(`нет подписки на ${screen}`);
};

const ASSIGNED_NOTE = 'exampleUi/todo/taskAssigned';
const COMPLETED_NOTE = 'exampleUi/todo/taskCompleted';

/** Новый конец после переподключения: ответы списка и назначенных. */
const nextEnd = (context = CONTEXT) =>
  new StubEnd(context)
    .answer('listTasks', ok(TASKS))
    .answer('listAssignedTasks', ok([]));

/** Исход промиса к концу `flush()`: не разрешённый к этому моменту — «ждёт». */
const soon = (promise: Promise<unknown>, end: StubEnd) =>
  Promise.race([
    promise.then(
      () => 'разрешён',
      () => 'отклонён',
    ),
    end.flush().then(() => 'ждёт'),
  ]);

/** Вкладка приложения страниц со своими `notFound`, субъект — из `context`. */
const strayTab = (
  notFound: PageClientSpec['notFound'],
  history?: PageHistoryPort,
  context: HelloContext = CONTEXT,
) => {
  const end = new StubEnd(context).answer('listTasks', ok(TASKS));
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end,
    observer: new MemoryUiObserver(),
    reviveSubject,
    ...(notFound === undefined ? {} : { notFound }),
    ...(history === undefined ? {} : { history }),
  });
  return { client, end };
};

describe('PageClient — незнакомый адрес (R-200)', () => {
  const NOTE = 'Такой страницы нет.';

  test('note — свои слова каркаса: в переходе по URL, по истории и по ссылке', async () => {
    const routed = strayTab({ note: NOTE });
    const booting = strayTab({ note: NOTE }, new MemoryPageHistory('/нет'));

    await routed.client.route('/нет');
    await routed.client.openLink({ screen: 'нет/такого/экрана', params: {} });
    await booting.client.boot();

    expect(routed.client.region('main').note).toBe(NOTE);
    expect(routed.client.region('side').note).toBe(NOTE);
    expect(booting.client.region('main').note).toBe(NOTE);
  });

  test.each(['/нет', '/todo/nothing', '/?page=x'])(
    'entry — экран входа в main без заметки: %s',
    async (url) => {
      const { client } = strayTab({ entry: 'menu' });

      await client.route(url);

      expect(client.region('main').view?.screen).toBe(MENU_ID);
      expect(client.region('main').note).toBeUndefined();
      expect(client.url()).toBe('/menu');
    },
  );

  test('entry и note: main — экран, прочая область — слова', async () => {
    const { client } = strayTab({ entry: 'menu', note: NOTE });

    await client.route('/нет');
    await client.openLink({ screen: 'нет/такого/экрана', params: {} });

    expect(client.region('main').view?.screen).toBe(MENU_ID);
    expect(client.region('side').note).toBe(NOTE);
  });

  test('неразборчивая соседняя область при разборчивом main — слова', async () => {
    const { client } = strayTab({ entry: 'menu', note: NOTE });

    await client.route('/?_side=%2Fnothing');

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side').note).toBe(NOTE);
  });

  test('гость (субъекта нет) — тот же экран без заметки', async () => {
    const { subject: _, ...guest } = CONTEXT;
    const { client } = strayTab({ entry: 'menu' }, undefined, guest);

    await client.route('/нет');

    expect(client.region('main')).toMatchObject({ status: 'ready' });
    expect(client.region('main').view?.screen).toBe(MENU_ID);
    expect(client.region('main').note).toBeUndefined();
  });

  test('прямая ссылка: запись заменяется адресом экрана, «Назад» уводит со страницы', async () => {
    const history = new MemoryPageHistory('/нет');
    const { client } = strayTab({ entry: 'menu' }, history);

    await client.boot();

    expect(client.region('main').view?.screen).toBe(MENU_ID);
    expect(history.current().url).toBe('/menu');
    expect(history.pushes).toBe(0);
    await history.back();
    expect(history.leaves).toBe(1);
  });

  test('переход внутри страницы: «Назад» — к прежнему экрану, без круга', async () => {
    const history = new MemoryPageHistory('/');
    const { client } = strayTab({ entry: 'menu' }, history);
    await client.boot();

    await client.route('/нет');
    expect(history.current().url).toBe('/menu');
    await history.back();

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(history.current().url).toBe('/');
    expect(history.pushes).toBe(1);

    await history.forward();

    expect(client.region('main').view?.screen).toBe(MENU_ID);
    expect(client.region('main').note).toBeUndefined();
  });

  test('косая черта на конце: открыт экран, в строке — адрес без черты, шага нет', async () => {
    const history = new MemoryPageHistory('/assigned/');
    const { client } = strayTab({ entry: 'menu' }, history);

    await client.boot();

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(history.current().url).toBe('/assigned');
    expect(history.pushes).toBe(0);
  });

  test('неизвестное имя входа — бросок при сборке', () => {
    expect(() => strayTab({ entry: 'nowhere' })).toThrow('nowhere');
    expect(() => strayTab({ entry: 'constructor' })).toThrow('constructor');
  });
});

describe('PageClient.route', () => {
  test('вход маршрута открывается в main: подписка раньше вызова, вызов — простая команда с requestId', async () => {
    const { client, end } = tab();

    await client.route('/');

    expect(end.sent).toStrictEqual([
      { kind: 'watch', watch: expect.any(String), address: LIST },
      {
        kind: 'call',
        id: expect.any(String),
        call: { module: 'todo', uc: 'listTasks', input: {}, requestId: 'r-1' },
      },
    ]);
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('main').view?.revision).toBe(1);
    expect(client.region('side').view).toBeUndefined();
  });

  test('маршрут /assigned — вход assigned', async () => {
    const end = new StubEnd().answer('listAssignedTasks', ok([]));
    const { client, text } = tab(end);

    await client.route('/assigned');

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(text.page()).toContain('Поручения');
  });

  test('маршрут /menu — вход menu: меню в main без вызовов на сервер, в тексте подпись и действия', async () => {
    const { client, end, text } = tab(new StubEnd());

    await client.route('/menu');

    expect(client.region('main').view?.screen).toBe(MENU_ID);
    expect(end.calls()).toEqual([]);
    expect(
      client.region('main').view?.actions.map((action) => action.name),
    ).toEqual(['tasks', 'assigned', 'profile', 'close']);
    expect(text.page()).toContain('Начать работу');
    expect(text.page()).toContain('Мои задачи');
    expect(text.page()).toContain('Поручения');
  });

  test('неразборчивый URL — вход start с заметкой: подписка на список и его чтение', async () => {
    const { client, end } = tab();

    await client.route('/нет');

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(end.sent.map((message) => message.kind)).toEqual(['watch', 'call']);
    expect(watchOf(end, LIST_ID)).toEqual(expect.any(String));
    expect(end.names()).toEqual(['listTasks']);
  });

  test('строка запроса — параметры адреса: /?page=1 — список, страница 1, без заметки', async () => {
    const { client } = tab();

    await client.route('/?page=1');

    expect(client.region('main').view?.address).toEqual({
      screen: LIST_ID,
      params: { page: 1 },
    });
    expect(client.region('main').note).toBeUndefined();
  });

  test('общий путь экрана — карточка задачи в main', async () => {
    const { client, end } = tab();

    await client.route(`/todo/taskCard?taskId=${TASK_A}`);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: { screen: CARD_ID, params: { taskId: TASK_A } },
    });
    expect(client.region('main').note).toBeUndefined();
    expect(end.names()).toEqual(['listTasks']);
  });

  test('кривое значение параметра — вход start с заметкой, промис разрешён, броска нет', async () => {
    const { client } = tab();

    await expect(client.route('/?page=x')).resolves.toBeUndefined();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
  });

  test('page() — текст страницы: заголовок экрана и задачи', async () => {
    const { text } = await listed();

    expect(text.page()).toContain('Мои задачи');
    expect(text.page()).toContain('Хлеб');
  });

  test('контекст hello — в виде: только чтение видно в шапке страницы', async () => {
    const end = new StubEnd({ ...CONTEXT, readOnly: true }).answer(
      'listTasks',
      ok(TASKS),
    );
    const { client, text } = await listed(end);

    expect(client.region('main').view?.context).toMatchObject({
      readOnly: true,
    });
    expect(text.page()).toContain('только чтение');
  });

  test('наблюдатель исполнителя получает записи клиента', async () => {
    const { observer } = await listed();

    expect(observer.kinds()).toContain('opened');
  });
});

describe('PageClient — moved', () => {
  test('moved на тот же Def — на месте в main, прежний экземпляр закрыт', async () => {
    const { client, end, text } = await listed();
    const [first = ''] = end.watches();

    const outcome = await client.submit('main', 'next', {});

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(client.region('main').view?.address).toEqual({
      screen: LIST_ID,
      params: { page: 1 },
    });
    expect(client.region('side').view).toBeUndefined();
    expect(end.unwatches()).toEqual([first]);
    expect(text.page()).toContain('Сыр');
  });

  test('moved на другой Def — в side; main остаётся списком: два экрана открыты вместе', async () => {
    const { client, end } = await listed();

    await client.submit('main', 'open', { taskId: TASK_B });

    expect(client.region('side').view?.screen).toBe(CARD_ID);
    expect(client.region('side').view?.data).toMatchObject({
      uuid: TASK_B,
      title: 'Молоко',
    });
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(end.unwatches()).toEqual([]);
  });

  test('второй moved в side — прежний экземпляр side закрыт', async () => {
    const { client, end } = await listed();
    await client.submit('main', 'open', { taskId: TASK_B });
    const [, card = ''] = end.watches();

    await client.submit('main', 'open', { taskId: TASK_A });

    expect(client.region('side').view?.data).toMatchObject({ title: 'Хлеб' });
    expect(end.unwatches()).toEqual([card]);
  });

  test('moved из side на другой Def — в main, прежний список закрыт, side остаётся', async () => {
    const { client, end } = await listed();
    await client.submit('main', 'open', { taskId: TASK_B });
    const [list = ''] = end.watches();

    await client.submit('side', 'back', {});

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side').view?.screen).toBe(CARD_ID);
    expect(end.unwatches()).toEqual([list]);
  });
});

describe('PageClient — исходы действий', () => {
  test('exited в main — текст выхода из Def и вход start заново; requestId — на каждый сигнал', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = await listed(end);
    const [first = ''] = end.watches();

    const outcome = await client.submit('main', 'create', { title: 'Хлеб' });

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(client.region('main').note).toBe('Задача создана');
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(end.calls()).toStrictEqual([
      { module: 'todo', uc: 'listTasks', input: {}, requestId: 'r-1' },
      {
        module: 'todo',
        uc: 'createTask',
        input: { title: 'Хлеб' },
        requestId: 'r-2',
      },
      { module: 'todo', uc: 'listTasks', input: {}, requestId: 'r-3' },
    ]);
    expect(end.unwatches()).toEqual([first]);
  });

  test('вопрос помнит ключ запроса, с которым спросили; без ключа — не помнит', async () => {
    const end = new StubEnd().answer('listTasks', ok(TASKS));
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });

    await client.submit('main', 'completeSelected', {});
    const gesture = client.region('main').confirm;
    await client.submit('main', 'completeSelected', {}, undefined, {
      requestId: 'r-1',
    });

    expect(gesture && PageFormSent.askedBy(gesture)).toBeUndefined();
    const asked = client.region('main').confirm;
    expect(asked && PageFormSent.askedBy(asked)).toBe('r-1');
  });

  test('confirm — ожидающее подтверждение области; confirm(region) — тот же вход с подтверждением', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('completeTasks', ok({}));
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });

    const asked = await client.submit('main', 'completeSelected', {});

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(end.names()).not.toContain('completeTasks');
    expect(client.region('main').confirm).toEqual({
      action: 'completeSelected',
      label: 'Выполнить выбранные задачи?',
      description: 'Выполненную задачу нельзя вернуть в работу.',
    });
    // Ввод формы бывает секретом и не JSON — в состояние он не идёт.
    expect(client.region('main').confirm).not.toHaveProperty('input');

    const done = await client.confirm('main');

    expect(done).toMatchObject({ kind: 'stayed' });
    expect(end.calls().filter((c) => c.uc === 'completeTasks')).toEqual([
      {
        module: 'todo',
        uc: 'completeTasks',
        input: { taskIds: [TASK_A] },
        requestId: expect.any(String),
      },
    ]);
    expect(client.region('main').confirm).toBeUndefined();
  });

  test('вход уходит как есть: значение варианта и поле без вариантов', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('assignTask', ok({}));
    const { client } = await listed(end);
    await client.submit('main', 'open', { taskId: TASK_B });

    await client.submit('side', 'assign', { assigneeId: testUuid(2) });

    expect(end.calls().find((c) => c.uc === 'assignTask')).toMatchObject({
      input: { taskId: TASK_B, assigneeId: testUuid(2) },
    });
  });

  test('refused действия — текст отказа заметкой области, вид прежний', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('completeTasks', err(ErrorDef.serialize(denied)));
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});

    const outcome = await client.confirm('main');

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
    expect(client.region('main').view?.status).toBe('ready');
  });

  test('refused загрузки — текст отказа и «Повторить»; retry открывает тот же адрес заново', async () => {
    const end = new StubEnd().answer(
      'listTasks',
      err(ErrorDef.serialize(denied)),
    );
    const { client, text } = tab(end);

    await client.route('/');

    expect(client.region('main').view?.status).toBe('refused');
    expect(text.region('main')).toContain(ErrorText.of(denied).summary);
    expect(text.region('main')).toContain('[Повторить]');

    end.answer('listTasks', ok(TASKS));
    await client.retry('main');

    expect(client.region('main').view?.status).toBe('ready');
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(end.names()).toEqual(['listTasks', 'listTasks']);
  });

  test('unavailable — заметка в области, вызова нет', async () => {
    const { client, end } = await listed();

    const outcome = await client.submit('main', 'completeSelected', {});

    expect(outcome).toMatchObject({ kind: 'unavailable', reason: 'disabled' });
    expect(client.region('main').note).toBe('Действие недоступно');
    expect(end.names()).toEqual(['listTasks']);
  });

  test('локальное действие — состояние в виде без вызова на сервер', async () => {
    const { client, end } = await listed();

    const outcome = await client.local('main', 'toggle', { taskId: TASK_B });

    expect(outcome).toMatchObject({ kind: 'changed' });
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_B] });
    expect(end.names()).toEqual(['listTasks']);
  });
});

describe('PageClient — сигналы и ревизия', () => {
  test('сигнал по подписке — перечитывание командой с eventId; ревизия растёт', async () => {
    const { client, end } = await listed();
    const [watch = ''] = end.watches();

    end.emit(signalOf(watch, 'e-1'));
    await end.flush();

    expect(end.calls().at(-1)).toStrictEqual({
      module: 'todo',
      uc: 'listTasks',
      input: {},
      eventId: 'e-1',
    });
    expect(client.region('main').view?.revision).toBe(2);
  });

  test('промис обработчика сигнала — после перечитывания: область ready, ревизия 2, refreshing снят', async () => {
    const { client, end } = await listed();
    const [watch = ''] = end.watches();

    await end.deliver(signalOf(watch, 'e-1'));

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: false,
      view: { revision: 2 },
    });
  });

  test('stale — «Не записано», вид заново на новых данных; действие не исполнено', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = await listed(end);
    const [watch = ''] = end.watches();
    end.emit(signalOf(watch, 'e-1'));
    await end.flush();

    const outcome = await client.submit('main', 'create', { title: 'Яйца' }, 1);

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(client.region('main').note).toBe(
      about(CREATE, PAGE_NOTES.unsavedFresh),
    );
    expect(client.region('main').view?.revision).toBe(2);
    expect(end.names()).not.toContain('createTask');
  });
});

describe('PageClient — watch-refused (D-UI-284)', () => {
  test('экземпляр живёт: вид на месте, заметки нет, сигнал не читает, перечитывание и действие проходят', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_C }));
    const { client, faults } = await listed(end);
    const [watch = ''] = end.watches();

    end.emit({ kind: 'watch-refused', watch });
    await end.flush();
    await end.deliver(signalOf(watch, 'e-1'));

    expect(end.names()).toEqual(['listTasks']);
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      view: { revision: 1 },
    });
    expect(client.region('main').note).toBeUndefined();

    // Тот же экземпляр: перечитывание по просьбе клиента растит его ревизию.
    await client.refresh();
    await end.flush();

    expect(end.names()).toEqual(['listTasks', 'listTasks']);
    expect(client.region('main').view?.revision).toBe(2);

    const outcome = await client.submit('main', 'create', { title: 'Яйца' }, 2);
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(end.names()).toContain('createTask');
    expect(client.region('main').status).toBe('ready');
    expect(faults).toEqual([]);
  });
});

describe('PageClient.inbox', () => {
  test('уведомление — во входящие: запись { notification, data, links }, текст — на странице; области не тронуты', async () => {
    const { client, end, text } = await listed();
    const revision = client.region('main').view?.revision;

    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(client.inbox().get()).toStrictEqual([
      {
        notification: ASSIGNED_NOTE,
        data: { title: 'Сыр' },
        links: [ASSIGNED],
      },
    ]);
    expect(text.page()).toContain('Входящие\n- Тебе назначена задача: Сыр');
    expect(client.region('main').view?.revision).toBe(revision);
    expect(client.region('side').view).toBeUndefined();
  });

  test('inbox() — один источник; subscribe зовёт сразу текущим, новое уведомление — новый массив', async () => {
    const { client, end } = tab();
    const log: (readonly PageInboxEntry[])[] = [];

    client.inbox().subscribe((entries) => {
      log.push(entries);
    });
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(client.inbox()).toBe(client.inbox());
    expect(log).toHaveLength(2);
    expect(log[0]).toEqual([]);
    expect(log[1]).toHaveLength(1);
    expect(log[1]).not.toBe(log[0]);
    expect(client.inbox().get()).toBe(log[1] ?? []);
  });

  test('повтор уведомления с тем же eventId отсеян', async () => {
    const { client, end } = tab();

    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(client.inbox().get()).toHaveLength(1);
  });

  test('тот же eventId у другого уведомления и другой eventId у того же — не повторы', async () => {
    const { client, end, text } = tab();

    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    end.emit(noteOf(COMPLETED_NOTE, 'Сыр', 'e-1'));
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-2'));
    await end.flush();

    expect(
      client
        .inbox()
        .get()
        .map((n) => n.notification),
    ).toEqual([ASSIGNED_NOTE, COMPLETED_NOTE, ASSIGNED_NOTE]);
    expect(text.page()).toBe(
      [
        'Входящие',
        '- Тебе назначена задача: Сыр',
        '- Поручение выполнено: Сыр',
        '- Тебе назначена задача: Сыр',
      ].join('\n'),
    );
  });

  test('повтор через SEEN_TTL_MS показан снова, на миллисекунду раньше — отсеян', async () => {
    const { client, end, clock } = tab();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    clock.advance(SEEN_TTL_MS - 1);
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();
    expect(client.inbox().get()).toHaveLength(1);
    clock.advance(1);
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(client.inbox().get()).toHaveLength(2);
  });

  test('во входящих — 50 записей: 51-е уведомление вытесняет первое', async () => {
    const { client, end } = tab();

    for (let n = 1; n <= INBOX_LIMIT + 1; n += 1) {
      end.emit(noteOf(ASSIGNED_NOTE, `Задача ${n}`, `e-${n}`));
    }
    await end.flush();

    const entries = client.inbox().get();
    expect(INBOX_LIMIT).toBe(50);
    expect(entries).toHaveLength(INBOX_LIMIT);
    expect(entries[0]?.data).toEqual({ title: 'Задача 2' });
    expect(entries.at(-1)?.data).toEqual({
      title: `Задача ${INBOX_LIMIT + 1}`,
    });
  });

  test('данные во входящих — как пришли: поле вне схемы Def не срезано', async () => {
    const { client, end } = tab();
    const data = { title: 'Сыр', extra: 1 };

    end.emit({
      kind: 'notification',
      notification: ASSIGNED_NOTE,
      data,
      links: [],
      eventId: 'e-1',
    });
    await end.flush();

    expect(client.inbox().get()).toStrictEqual([
      {
        notification: ASSIGNED_NOTE,
        data: { title: 'Сыр', extra: 1 },
        links: [],
      },
    ]);
  });

  test('кнопки-ссылки уведомления — во входящих с подписью из Def по имени (D-UI-168)', async () => {
    const { client, end } = tab();
    const link = 'https://example.org/tasks/1';

    end.emit({
      kind: 'notification',
      notification: ASSIGNED_NOTE,
      data: { title: 'Сыр' },
      links: [ASSIGNED],
      eventId: 'e-1',
      outlinks: [{ name: 'details', link }],
    });
    await end.flush();

    expect(client.inbox().get()).toStrictEqual([
      {
        notification: ASSIGNED_NOTE,
        data: { title: 'Сыр' },
        links: [ASSIGNED],
        outlinks: [{ name: 'details', label: 'Открыть задачу', link }],
      },
    ]);
  });

  test('кнопка-ссылка не из Def (нет такого имени или это действие с UC) — не показана, без броска', async () => {
    const { client, end } = tab();

    end.emit({
      kind: 'notification',
      notification: ASSIGNED_NOTE,
      data: { title: 'Сыр' },
      links: [ASSIGNED],
      eventId: 'e-1',
      outlinks: [
        { name: 'нетТакой', link: 'https://example.org/a' },
        { name: 'complete', link: 'https://example.org/b' },
      ],
    });
    await end.flush();

    expect(client.inbox().get()).toStrictEqual([
      {
        notification: ASSIGNED_NOTE,
        data: { title: 'Сыр' },
        links: [ASSIGNED],
      },
    ]);
  });

  test('уведомление с неизвестным id — не показано, без броска; запись defect без данных', async () => {
    const { client, end, observer } = tab();

    end.emit(noteOf('exampleUi/todo/нетТакого', 'Секрет', 'e-1'));
    await end.flush();

    expect(client.inbox().get()).toEqual([]);
    const defects = observer.records.filter((r) => r.kind === 'defect');
    expect(defects).toMatchObject([
      { node: 'exampleUi/todo/нетТакого', text: PAGE_DEFECTS.unknown },
    ]);
    expect(JSON.stringify(defects)).not.toContain('Секрет');
  });

  test('данные уведомления не по схеме Def — не показаны, defect; верное с тем же ключом позже показано', async () => {
    const { client, end, observer, text } = tab();

    end.emit({
      kind: 'notification',
      notification: ASSIGNED_NOTE,
      data: { title: 42 },
      links: [],
      eventId: 'e-1',
    });
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(observer.records.filter((r) => r.kind === 'defect')).toMatchObject([
      { node: ASSIGNED_NOTE, text: PAGE_DEFECTS.badData },
    ]);
    expect(client.inbox().get()).toStrictEqual([
      {
        notification: ASSIGNED_NOTE,
        data: { title: 'Сыр' },
        links: [ASSIGNED],
      },
    ]);
    expect(text.page()).toBe('Входящие\n- Тебе назначена задача: Сыр');
  });

  test('бросок подписчика входящих — в faults с узлом канала; уведомление во входящих', async () => {
    const { client, end, faults } = tab();
    const boom = new Error('подписчик упал');
    let armed = false;
    client.inbox().subscribe(() => {
      if (armed) throw boom;
    });
    armed = true;

    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(client.inbox().get()).toHaveLength(1);
    expect(faults.find((f) => f.error === boom)?.node).toBe(PAGE_CHANNEL);
  });

  test('ссылка с недекодируемым адресом — заметка в side, вызова нет, main не тронут', async () => {
    const { client, end } = await listed();
    const sent = end.sent.length;

    await client.openLink({ screen: 'нет/такого/экрана', params: {} });

    expect(client.region('side').note).toBe(PAGE_NOTES.notFound);
    expect(client.region('side').view).toBeUndefined();
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(end.sent.length).toBe(sent);
  });

  test('ссылка уведомления открывается в side; main остаётся', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]));
    const { client } = await listed(end);
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();
    const link = client.inbox().get()[0]?.links[0];
    if (link === undefined) throw new Error('в уведомлении нет ссылки');

    await client.openLink(link);

    expect(client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(end.calls().at(-1)).toStrictEqual({
      module: 'todo',
      uc: 'listAssignedTasks',
      input: {},
      requestId: expect.any(String),
    });
  });
});

describe('PageClient.forgetNote и смена человека', () => {
  const other = { ...CONTEXT, subject: { uuid: testUuid(9), roles: [] } };
  const titles = (client: PageClient) =>
    client
      .inbox()
      .get()
      .map(({ data }) => data);

  test('forgetNote убирает запись; повтор того же события её не вернёт', async () => {
    const { client, end } = tab();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    end.emit(noteOf(ASSIGNED_NOTE, 'Хлеб', 'e-2'));
    await end.flush();
    const [first] = client.inbox().get();

    if (first !== undefined) client.forgetNote(first);
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    expect(titles(client)).toEqual([{ title: 'Хлеб' }]);
  });

  test('вошёл другой — входящих нет, и то же событие ему приходит', async () => {
    const { client, end } = await listed();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();
    const next = nextEnd(other);
    const sizes: number[] = [];
    client.inbox().subscribe((entries) => sizes.push(entries.length));

    end.drop();
    await client.attach(next);
    await next.flush();
    expect(sizes).toEqual([1, 0]);
    next.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await next.flush();

    expect(titles(client)).toEqual([{ title: 'Сыр' }]);
  });

  test('новое соединение с другими ролями — записей нет', async () => {
    const { client, end } = await listed();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();
    const next = nextEnd({
      ...CONTEXT,
      subject: { uuid: CONTEXT.subject.uuid, roles: ['ADMIN'] as never[] },
    });

    end.drop();
    await client.attach(next);
    await next.flush();

    expect(titles(client)).toEqual([]);
  });

  test('тот же человек с другими ролями на том же соединении — записи на месте', async () => {
    const { client, end } = await listed();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();

    end.emit({
      kind: 'context',
      context: {
        ...CONTEXT,
        subject: { uuid: CONTEXT.subject.uuid, roles: ['ADMIN'] as never[] },
      },
    });
    await end.flush();

    expect(titles(client)).toEqual([{ title: 'Сыр' }]);
  });
});

describe('PageClient — снимок вкладки', () => {
  test('snapshot — JSON без потерь; resume на новой вкладке возвращает обе области и состояние', async () => {
    const first = await listed();
    await first.client.local('main', 'toggle', { taskId: TASK_A });
    await first.client.submit('main', 'open', { taskId: TASK_B });
    const snapshot = first.client.snapshot();

    expect(JSON.parse(JSON.stringify(snapshot))).toStrictEqual(snapshot);

    const second = tab();
    await second.client.resume(snapshot);

    expect(second.client.region('main').view?.address).toEqual(LIST);
    expect(second.client.region('main').view?.state).toEqual({
      selected: [TASK_A],
    });
    expect(second.client.region('side').view?.screen).toBe(CARD_ID);
    expect(second.client.region('side').view?.data).toMatchObject({
      title: 'Молоко',
    });
  });

  test.each([
    ['undefined', undefined],
    ['null', null],
    ['строка', 'мусор'],
    ['число', 42],
    ['массив', []],
  ])(
    'resume(%s) — вход start в main, side пуста, без броска',
    async (_name, json) => {
      const { client } = tab();

      await client.resume(json);

      expect(client.region('main').view?.address).toEqual(LIST);
      expect(client.region('side').view).toBeUndefined();
    },
  );

  test.each([
    { name: 'число', side: 42 },
    { name: 'адрес-строка', side: { address: 'мусор', revision: 1 } },
    {
      name: 'чужой экран',
      side: { address: { screen: 'нет/такого', params: {} }, revision: 1 },
    },
  ])(
    'side снимка — $name: main восстановлен, side пуста, без броска',
    async ({ side }) => {
      const first = await listed();
      const second = tab();

      await second.client.resume({ ...first.client.snapshot(), side });

      expect(second.client.region('main').view?.address).toEqual(LIST);
      expect(second.client.region('side').view).toBeUndefined();
    },
  );

  test('main с невосстановленным адресом в снимке — вход start', async () => {
    const first = await listed();
    const broken = JSON.parse(
      JSON.stringify(first.client.snapshot()).replace(LIST_ID, 'нет/такого'),
    );
    const second = tab();

    await second.client.resume(broken);

    expect(second.client.region('main').view?.address).toEqual(LIST);
  });
});

describe('PageClient — состояния области: открытие', () => {
  test('первое открытие: route синхронно ставит loading с адресом, затем ready; журнал empty → loading → ready', async () => {
    const { client } = tab();
    const log = journal(client, 'main');

    const routing = client.route('/');

    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: LIST,
      refreshing: false,
    });
    expect(client.region('main').view).toBeUndefined();
    await routing;
    expect(statuses(log)).toEqual(['empty', 'loading', 'ready']);
    expect(log[0]).toEqual({ status: 'empty', refreshing: false, issues: [] });
    const ready = client.region('main');
    expect(ready.view?.screen).toBe(LIST_ID);
    expect(ready.address).toEqual(LIST);
    expect(ready.refreshing).toBe(false);
    expect(ready.stale).toBeUndefined();
  });

  test('загрузка в отказ: журнал loading → refused, вид отказа', async () => {
    const end = new StubEnd().answer(
      'listTasks',
      err(ErrorDef.serialize(denied)),
    );
    const { client } = tab(end);
    const log = journal(client, 'main');

    await client.route('/');

    expect(statuses(log)).toEqual(['empty', 'loading', 'refused']);
    expect(client.region('main').view?.status).toBe('refused');
    expect(client.region('main').refreshing).toBe(false);
  });

  test('«Повторить»: снова loading с тем же адресом, затем ready', async () => {
    const end = new StubEnd().answer(
      'listTasks',
      err(ErrorDef.serialize(denied)),
    );
    const { client } = tab(end);
    await client.route('/');
    end.answer('listTasks', ok(TASKS));
    const log = journal(client, 'main');

    const retrying = client.retry('main');

    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: LIST,
    });
    await retrying;
    expect(statuses(log)).toEqual(['refused', 'loading', 'ready']);
  });

  test('выход в main: в loading входа start уже видна заметка выхода', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = await listed(end);
    const log = journal(client, 'main');

    await client.submit('main', 'create', { title: 'Хлеб' });

    expect(statuses(log)).toEqual(['ready', 'loading', 'ready']);
    expect(log[1]).toMatchObject({ address: LIST, note: 'Задача создана' });
  });

  test('пока грузится новый экран, прежнего экземпляра в области нет: подписка снята, действие — unavailable/closed', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .hold('listAssignedTasks');
    const { client } = await listed(end);
    const [list = ''] = end.watches();

    const routing = client.route('/assigned');

    expect(end.unwatches()).toEqual([list]);
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: ASSIGNED,
    });
    expect(await client.submit('main', 'next', {})).toEqual({
      kind: 'unavailable',
      reason: 'closed',
    });
    expect(client.region('main').note).toBeUndefined();
    end.release('listAssignedTasks');
    await routing;
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('main').note).toBeUndefined();
  });

  test('действие по области в loading заметку открытия не трогает: заметка выхода остаётся и на новом экране', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = await listed(end);
    end.hold('listTasks');

    const creating = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      note: 'Задача создана',
    });
    const outcome = await client.submit('main', 'next', {});

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'closed' });
    expect(client.region('main').note).toBe('Задача создана');
    end.release('listTasks');
    await creating;
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      note: 'Задача создана',
    });
  });

  test('исход действия ушедшего экземпляра область не трогает: выход после перехода не открывает вход start', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .answer('createTask', ok({ taskId: TASK_A }))
      .hold('createTask');
    const { client } = await listed(end);

    const creating = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    await client.route('/assigned');
    const log = journal(client, 'main');
    end.release('createTask');
    const outcome = await creating;
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited' });
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('main').note).toBeUndefined();
    expect(statuses(log)).toEqual(['ready']);
  });

  test('неразборчивый URL во время загрузки — побеждает вход start с заметкой, опоздавший экземпляр закрыт', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .hold('listAssignedTasks');
    const { client } = tab(end);

    const routing = client.route('/assigned');
    await client.route('/нет');
    end.release('listAssignedTasks');
    await routing;
    await end.flush();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(end.unwatches()).toEqual([watchOf(end, ASSIGNED_ID)]);
  });

  test('недекодируемая ссылка во время загрузки side: side пуста с заметкой, опоздавший экземпляр закрыт', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .hold('listAssignedTasks');
    const { client } = await listed(end);

    const opening = client.openLink(ASSIGNED);
    expect(client.region('side').status).toBe('loading');
    await client.openLink({ screen: 'нет/такого', params: {} });
    end.release('listAssignedTasks');
    await opening;
    await end.flush();

    expect(client.region('side')).toMatchObject({
      status: 'empty',
      note: PAGE_NOTES.notFound,
    });
    expect(end.unwatches()).toEqual([watchOf(end, ASSIGNED_ID)]);
  });

  test('два открытия в одну область без ожидания: в области последнее начатое; экземпляр первого закрыт и в область не встал', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .hold('listTasks');
    const { client } = tab(end);
    const log = journal(client, 'main');

    const first = client.route('/');
    const second = client.route('/assigned');
    await second;
    end.release('listTasks');
    await first;
    await end.flush();

    expect(client.region('main').view?.address).toEqual(ASSIGNED);
    expect(end.unwatches()).toEqual([watchOf(end, LIST_ID)]);
    expect(log.some((state) => state.view?.screen === LIST_ID)).toBe(false);
  });

  test('resume: области снимка проходят loading со своим адресом, затем ready', async () => {
    const first = await listed();
    await first.client.submit('main', 'open', { taskId: TASK_B });
    const snapshot = first.client.snapshot();
    const second = tab();
    const main = journal(second.client, 'main');
    const side = journal(second.client, 'side');

    await second.client.resume(snapshot);

    expect(statuses(main).slice(-2)).toEqual(['loading', 'ready']);
    expect(main.at(-2)?.address).toEqual(LIST);
    expect(statuses(side).slice(-2)).toEqual(['loading', 'ready']);
    expect(side.at(-2)?.address).toEqual(snapshot.side?.address);
  });
});

describe('PageClient — состояния области: отказ открытия', () => {
  const failed: PageViewState = {
    status: 'empty',
    refreshing: false,
    note: PAGE_NOTES.failed,
    issues: [],
    failed: true,
  };

  test('код экрана не загрузился: loading → empty с заметкой, route отказал; следующий route открывает экран', async () => {
    const { codes, broken } = breakable();
    broken.add(TaskListScreenDef.name);
    const { client } = tab(undefined, codes);
    const log = journal(client, 'main');

    await expect(client.route('/')).rejects.toThrow('не загрузился');

    expect(statuses(log)).toEqual(['empty', 'loading', 'empty']);
    expect(client.region('main')).toEqual(failed);
    broken.clear();
    await client.route('/');
    expect(client.region('main').view?.screen).toBe(LIST_ID);
  });

  test('отказ открытия поверх готового экрана: прежний снят, область пуста с заметкой; повтор — новым переходом', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]));
    const { codes, broken } = breakable();
    const { client } = tab(end, codes);
    await client.route('/');
    const log = journal(client, 'main');
    broken.add(AssignedTasksScreenDef.name);

    await expect(client.route('/assigned')).rejects.toThrow('не загрузился');

    expect(statuses(log)).toEqual(['ready', 'loading', 'empty']);
    expect(client.region('main')).toEqual(failed);
    expect(end.unwatches()).toEqual([watchOf(end, LIST_ID)]);
    broken.clear();
    await client.route('/assigned');
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
  });

  test('опоздавший отказ открытия область не трогает: в ней последнее начатое', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('listAssignedTasks', ok([]))
      .hold('listAssignedTasks');
    const { codes, broken } = breakable();
    broken.add(TaskListScreenDef.name);
    const { client } = tab(end, codes);

    const first = client.route('/');
    const second = client.route('/assigned');
    await expect(first).rejects.toThrow('не загрузился');
    expect(client.region('main').status).toBe('loading');
    end.release('listAssignedTasks');
    await second;

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('main').note).toBeUndefined();
  });

  test('resume: main восстановлен, side бросил — main готова со своим видом, side пуста с заметкой', async () => {
    const first = await listed();
    await first.client.submit('main', 'open', { taskId: TASK_B });
    const snapshot = first.client.snapshot();
    const { codes, broken } = breakable();
    broken.add(TaskCardScreenDef.name);
    const second = tab(undefined, codes);

    await expect(second.client.resume(snapshot)).rejects.toThrow(
      'не загрузился',
    );

    expect(second.client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
    });
    expect(second.client.region('main').view?.screen).toBe(LIST_ID);
    expect(second.client.region('side')).toEqual(failed);
  });

  test('resume: отказ restore — отказ вызывающему, области снимка не остаются в loading', async () => {
    const first = await listed();
    await first.client.submit('main', 'open', { taskId: TASK_B });
    const snapshot = first.client.snapshot();
    const { codes, broken } = breakable();
    broken.add(TaskListScreenDef.name);
    const second = tab(undefined, codes);

    await expect(second.client.resume(snapshot)).rejects.toThrow(
      'не загрузился',
    );

    expect(second.client.region('main')).toEqual(failed);
    expect(second.client.region('side').status).toBe('empty');
  });
});

describe('PageClient — состояния области: перечитывание', () => {
  test('сразу после сигнала — refreshing и прежняя ревизия; после flush — признак снят, ревизия 2', async () => {
    const { client, end } = await listed();
    const log = journal(client, 'main');
    const [watch = ''] = end.watches();

    end.emit(signalOf(watch, 'e-1'));

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: true,
    });
    expect(client.region('main').view?.revision).toBe(1);
    await end.flush();
    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('main').view?.revision).toBe(2);
    expect(refreshPeriods(log)).toBe(1);
  });

  test('два сигнала подряд — один период refreshing, итог снят, ревизия выросла', async () => {
    const { client, end } = await listed();
    const log = journal(client, 'main');
    const [watch = ''] = end.watches();

    end.emit(signalOf(watch, 'e-1'));
    end.emit(signalOf(watch, 'e-2'));
    await end.flush();

    expect(refreshPeriods(log)).toBe(1);
    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('main').view?.revision).toBeGreaterThan(1);
  });

  test('перечитывание в отказ — refused, refreshing снят', async () => {
    const { client, end } = await listed();
    const [watch = ''] = end.watches();
    end.answer('listTasks', err(ErrorDef.serialize(denied)));

    end.emit(signalOf(watch, 'e-1'));
    await end.flush();

    expect(client.region('main')).toMatchObject({
      status: 'refused',
      refreshing: false,
    });
    expect(client.region('main').view?.status).toBe('refused');
  });

  test('сигнал по подписке side не трогает refreshing в main', async () => {
    const { client, end } = await listed();
    await client.submit('main', 'open', { taskId: TASK_B });

    end.emit(signalOf(watchOf(end, CARD_ID), 'e-1'));

    expect(client.region('side').refreshing).toBe(true);
    expect(client.region('main').refreshing).toBe(false);
    await end.flush();
    expect(client.region('side').refreshing).toBe(false);
  });

  test('сигнал во время загрузки refreshing не ставит: область в loading, после загрузки признак снят', async () => {
    const end = new StubEnd().answer('listTasks', ok(TASKS)).hold('listTasks');
    const { client } = tab(end);
    const log = journal(client, 'main');

    const routing = client.route('/');
    await end.flush();
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));

    expect(client.region('main')).toMatchObject({
      status: 'loading',
      refreshing: false,
    });
    end.release('listTasks');
    await routing;
    await end.flush();
    expect(client.region('main').refreshing).toBe(false);
    expect(refreshPeriods(log)).toBe(0);
  });

  test('сигнал по неизвестной подписке refreshing не ставит', async () => {
    const { client, end } = await listed();

    end.emit(signalOf('w-нет', 'e-1'));

    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('side').refreshing).toBe(false);
  });
});

describe('PageClient — состояния области: устаревшее действие', () => {
  /** Список после перечитывания до ревизии 2 и действие по ревизии 1. */
  const staled = async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const t = await listed(end);
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    const outcome = await t.client.submit(
      'main',
      'create',
      { title: 'Яйца' },
      1,
    );
    return { ...t, outcome };
  };

  test('исход stale — stale: revision, дело названо несделанным', async () => {
    const { client, outcome } = await staled();

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: 'revision',
      note: about(CREATE, PAGE_NOTES.unsavedFresh),
    });
  });

  test('перечитывание отметку stale не снимает', async () => {
    const { client, end } = await staled();

    end.emit(signalOf(watchOf(end, LIST_ID), 'e-2'));
    await end.flush();

    expect(client.region('main').view?.revision).toBe(3);
    expect(client.region('main')).toMatchObject({
      stale: 'revision',
      note: about(CREATE, PAGE_NOTES.unsavedFresh),
    });
  });

  test.each([
    {
      name: 'rejected',
      next: (client: PageClient) =>
        client.submit('main', 'create', { title: '' }),
    },
    {
      name: 'локальное changed',
      next: (client: PageClient) =>
        client.local('main', 'toggle', { taskId: TASK_A }),
    },
  ])('следующий исход ($name) снимает stale', async ({ next }) => {
    const { client } = await staled();

    await next(client);

    expect(client.region('main').stale).toBeUndefined();
  });
});

describe('PageClient — состояния области: контракт источника', () => {
  test('инварианты на каждом значении журнала: вид ⇔ ready/refused, адрес ⇔ не empty, значения JSON и не меняются после выдачи', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = tab(end);
    const seen: { state: PageViewState; json: string }[] = [];
    for (const region of ['main', 'side'] as const) {
      client.source(region).subscribe((state) => {
        seen.push({ state, json: JSON.stringify(state) });
      });
    }
    const main = journal(client, 'main');

    await client.openLink({ screen: 'нет/такого', params: {} });
    await client.route('/');
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'open', { taskId: TASK_B });
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    await client.submit('main', 'create', { title: '' });
    await client.submit('main', 'create', { title: 'Яйца' }, 1);
    await client.submit('main', 'create', { title: 'Хлеб' });
    end.answer('listTasks', err(ErrorDef.serialize(denied)));
    await client.retry('main');

    expect(new Set(statuses(main))).toEqual(
      new Set(['empty', 'loading', 'ready', 'refused']),
    );
    for (const [index, { state, json }] of seen.entries()) {
      const viewed = state.status === 'ready' || state.status === 'refused';
      expect(state.view !== undefined).toBe(viewed);
      if (state.view !== undefined) {
        expect(state.status).toBe(state.view.status);
        expect(state.address).toEqual(state.view.address);
      }
      expect(state.address === undefined).toBe(state.status === 'empty');
      expect(typeof state.refreshing).toBe('boolean');
      expect(Array.isArray(state.issues)).toBe(true);
      expect(JSON.parse(json)).toEqual(state);
      expect(state).not.toBe(seen[index - 1]?.state);
    }
  });

  test('бросок подписчика источника не рвёт submit: исход вернулся, faults получил UiFault с ошибкой', async () => {
    const { client, faults } = await listed();
    const boom = new Error('подписчик упал');
    let armed = false;
    client.source('main').subscribe(() => {
      if (armed) throw boom;
    });
    armed = true;

    const outcome = await client.submit('main', 'next', {});

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(client.region('main').view?.address).toEqual({
      screen: LIST_ID,
      params: { page: 1 },
    });
    const fault = faults.find((f) => f.error === boom);
    expect(fault).toBeDefined();
    expect(fault?.node).toBe(LIST_ID);
    expect(fault?.trace).toBeDefined();
  });

  test('бросок подписчика пустой области — узел UiFault — имя канала', async () => {
    const { client, faults } = tab();
    const boom = new Error('подписчик упал');
    let armed = false;
    client.source('side').subscribe(() => {
      if (armed) throw boom;
    });
    armed = true;

    await client.openLink({ screen: 'нет/такого', params: {} });

    expect(client.region('side').status).toBe('empty');
    expect(faults.find((f) => f.error === boom)?.node).toBe(PAGE_CHANNEL);
  });

  test('source(name) — один объект на всё время жизни вкладки; region(name) — его текущее значение', async () => {
    const { client } = tab();
    const main = client.source('main');

    await client.route('/');
    await client.resume(client.snapshot());

    expect(client.source('main')).toBe(main);
    expect(client.source('side')).not.toBe(main);
    expect(client.region('main')).toBe(main.get());
  });
});

describe('PageClient — обрыв и переподключение', () => {
  const offline = 'offline';
  const failed: PageViewState = {
    status: 'empty',
    refreshing: false,
    note: PAGE_NOTES.failed,
    issues: [],
    failed: true,
  };

  test('обрыв: у готовой main — stale offline, вид прежний; у пустой side пометки нет', async () => {
    const { client, end } = await listed();
    const view = client.region('main').view;

    end.drop();
    await end.flush();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: offline,
      refreshing: false,
    });
    expect(client.region('main').view).toStrictEqual(view);
    expect(client.region('side')).toEqual({
      status: 'empty',
      refreshing: false,
      issues: [],
    });
  });

  test('без связи submit, confirm, local — unavailable disabled: исполнитель не звался, на провод ничего', async () => {
    const { client, end, observer } = await listed();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    expect(client.region('main').confirm).toBeDefined();
    end.drop();
    const records = observer.records.length;

    const disabled = { kind: 'unavailable', reason: 'disabled' } as const;
    expect(await client.confirm('main')).toEqual(disabled);
    expect(await client.submit('main', 'create', { title: 'Хлеб' })).toEqual(
      disabled,
    );
    expect(await client.local('main', 'toggle', { taskId: TASK_B })).toEqual(
      disabled,
    );

    expect(observer.records.slice(records)).toEqual([]);
    expect(end.afterBreak).toEqual([]);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('main')).toMatchObject({
      note: PAGE_NOTES.unavailable,
      stale: offline,
    });
  });

  test('без связи route — main в loading с пометкой, вызовов нет, промис ждёт; после attach — экран по новому концу, промис разрешён', async () => {
    const { client, end, observer } = await listed();
    end.drop();

    const routing = client.route('/assigned');

    expect(await soon(routing, end)).toBe('ждёт');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: ASSIGNED,
      stale: offline,
    });
    expect(end.afterBreak).toEqual([]);
    expect(observer.kinds()).not.toContain('defect');
    const end2 = nextEnd();
    await client.attach(end2);
    expect(await soon(routing, end2)).toBe('разрешён');
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: ASSIGNED,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(end2.names()).toEqual(['listAssignedTasks']);
  });

  test('без связи неразборчивый URL — вход start в loading с пометкой и заметкой, вызовов нет; после attach — вход start с заметкой', async () => {
    const { client, end } = tab();
    end.drop();

    const routing = client.route('/нет');

    expect(await soon(routing, end)).toBe('ждёт');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: LIST,
      stale: offline,
      note: PAGE_NOTES.notFound,
    });
    expect(end.sent).toEqual([]);
    expect(end.afterBreak).toEqual([]);
    const end2 = nextEnd();
    await client.attach(end2);
    expect(await soon(routing, end2)).toBe('разрешён');
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
    expect(end2.names()).toEqual(['listTasks']);
  });

  test('два перехода без связи в одну область: первый промис разрешён сразу, после attach открыт последний', async () => {
    const { client, end } = await listed();
    end.drop();

    const first = client.route('/');
    const second = client.route('/assigned');

    expect(await soon(first, end)).toBe('разрешён');
    expect(await soon(second, end)).toBe('ждёт');
    const end2 = nextEnd();
    await client.attach(end2);
    await second;
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(end2.names()).toEqual(['listAssignedTasks']);
  });

  test('отложенный переход, код экрана которого не загрузился: attach разрешён, промис перехода отклонён, область пуста с заметкой', async () => {
    const { codes, broken } = breakable();
    const { client, end } = tab(undefined, codes);
    end.drop();
    broken.add(AssignedTasksScreenDef.name);

    const routing = client.route('/assigned').then(
      () => 'разрешён',
      (error: Error) => error.message,
    );
    await client.attach(nextEnd());

    expect(await routing).toContain('не загрузился');
    expect(client.region('main')).toEqual(failed);
  });

  test('attach: у области с экземпляром по новому концу сначала watch, затем call загрузки с новым requestId', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd();

    await client.attach(end2);

    expect(end2.sent).toStrictEqual([
      { kind: 'watch', watch: expect.any(String), address: LIST },
      {
        kind: 'call',
        id: expect.any(String),
        call: {
          module: 'todo',
          uc: 'listTasks',
          input: {},
          requestId: expect.any(String),
        },
      },
    ]);
    const requestIds = (e: StubEnd) =>
      e.calls().map((call) => ('requestId' in call ? call.requestId : ''));
    const [restored = ''] = requestIds(end2);
    expect(requestIds(end)).not.toContain(restored);
  });

  test('attach: подписок по новому концу — по одной на экземпляр области; unwatch прежних нет нигде', async () => {
    const { client, end } = await listed();
    await client.submit('main', 'open', { taskId: TASK_B });
    const side = client.region('side').address;
    if (side === undefined) throw new Error('side пуста');
    end.drop();
    const end2 = nextEnd();

    await client.attach(end2);

    const watched = end2.sent.flatMap((m) =>
      m.kind === 'watch' ? [m.address] : [],
    );
    expect(watched).toHaveLength(2);
    expect(watched).toContainEqual(LIST);
    expect(watched).toContainEqual(side);
    expect(end2.unwatches()).toEqual([]);
    expect(end.afterBreak).toEqual([]);
    expect(client.region('side').view?.screen).toBe(CARD_ID);
  });

  test('после attach — ревизия +1, состояние экрана из снимка; stale, refreshing и отметки сняты', async () => {
    const { client, end } = await listed();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    expect(client.region('main').confirm).toBeDefined();
    end.drop();

    await client.attach(nextEnd());

    const main = client.region('main');
    expect(main).toMatchObject({ status: 'ready', refreshing: false });
    expect(main.view?.revision).toBe(2);
    expect(main.view?.state).toEqual({ selected: [TASK_A] });
    expect(main.stale).toBeUndefined();
    expect(main.note).toBeUndefined();
    expect(main.confirm).toBeUndefined();
  });

  test('пока загрузка восстановления удержана — прежний вид с refreshing и stale offline; затем сняты', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd().hold('listTasks');

    const attaching = client.attach(end2);
    await end2.flush();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: true,
      stale: offline,
    });
    expect(client.region('main').view?.revision).toBe(1);
    end2.release('listTasks');
    await attaching;
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(client.region('main').view?.revision).toBe(2);
  });

  test('экземпляр, ушедший в отказ из-за обрыва во время загрузки, после attach — ready', async () => {
    const end = new StubEnd().answer('listTasks', ok(TASKS)).hold('listTasks');
    const { client } = tab(end);
    const routing = client.route('/');
    await end.flush();

    end.drop();
    await routing;
    expect(client.region('main')).toMatchObject({
      status: 'refused',
      stale: offline,
    });
    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('восстановление, код экрана которого не загрузился, — область пуста с заметкой «Экран недоступен»; attach разрешён; в faults — узел канала, текст без данных', async () => {
    const { codes, broken } = breakable();
    const { client, end, faults } = tab(undefined, codes);
    await client.route('/');
    end.drop();
    broken.add(TaskListScreenDef.name);

    await client.attach(nextEnd());

    expect(client.region('main')).toEqual(failed);
    expect(
      faults.map((fault) => [fault.node, (fault.error as Error).message]),
    ).toEqual([[PAGE_CHANNEL, PAGE_FAULTS.resync]]);
  });

  test('форма по ревизии до обрыва после attach — исход stale, команда не ушла', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd().answer('createTask', ok({ taskId: TASK_A }));
    await client.attach(end2);

    const outcome = await client.submit('main', 'create', { title: 'Яйца' }, 1);

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(end2.names()).not.toContain('createTask');
  });

  test('переход во время восстановления побеждает: в области экран перехода, восстановленный экземпляр закрыт', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd().hold('listTasks');
    const attaching = client.attach(end2);
    await end2.flush();

    await client.route('/assigned');
    end2.release('listTasks');
    await attaching;
    await end2.flush();

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('main').stale).toBeUndefined();
    expect(end2.unwatches()).toEqual([watchOf(end2, LIST_ID)]);
  });

  test('действие в полёте и обрыв — исход refused, заметка «связь прервалась» вместо текста отказа', async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('createTask', ok({ taskId: TASK_A }))
      .hold('createTask');
    const { client } = await listed(end);
    const creating = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();

    end.drop();
    const outcome = await creating;

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: offline,
      note: about(CREATE, PAGE_NOTES.interruptedAct),
    });
    expect(PAGE_NOTES.interruptedAct).toBe(
      'Связь прервалась. Записалось ли, пока неизвестно.',
    );
  });

  /** Создание задачи ушло, ответа нет: связь пропала раньше него. */
  const interrupted = async () => {
    const end = answered().hold('createTask');
    const t = await listed(end);
    const creating = t.client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    end.drop();
    await creating;
    return t;
  };

  test('обрыв в ожидании у действия с командой: после перечитывания — «могла записаться»', async () => {
    const { client } = await interrupted();

    expect(client.region('main').note).toBe(
      about(CREATE, PAGE_NOTES.interruptedAct),
    );
    await client.attach(nextEnd());

    expect(client.region('main').stale).toBeUndefined();
    expect(client.region('main').note).toBe(
      about(CREATE, PAGE_NOTES.unconfirmed),
    );
  });

  test('обрыв в ожидании у варианта вклада с командой: «могла записаться», без броска', async () => {
    const user = ok({ userId: SUBJECT_ID, active: true });
    const end = answered().answer('getUser', user).hold('createTask');
    const { client } = tab(end);
    await client.route('/profile/profileSummary');
    const adding = client.submit('main', 'tasksSection.add', {
      title: 'Хлеб',
    });
    await end.flush();

    end.drop();
    expect(await adding).toMatchObject({ kind: 'refused' });
    const added = '➕ Добавить задачу';
    expect(client.region('main').note).toBe(
      about(added, PAGE_NOTES.interruptedAct),
    );
    await client.attach(nextEnd().answer('getUser', user));

    expect(client.region('main').note).toBe(
      about(added, PAGE_NOTES.unconfirmed),
    );
  });

  test('обрыв у действия без команды: после перечитывания заметки нет', async () => {
    const end = answered();
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const load = codes.screen.bind(codes);
    // Шаг «Дальше» обрывает связь и бросает: записывать ему нечего.
    codes.screen = async (def) => {
      const unit = await load(def);
      const step = unit.step.bind(unit);
      Object.assign(unit, {
        step: (name: string) =>
          name !== 'next'
            ? step(name)
            : {
                done: () => {
                  end.drop();
                  throw new Error('шаг «Дальше» не вышел');
                },
              },
      });
      return unit;
    };
    const { client } = tab(end, codes);
    await client.route('/');

    const outcome = await client.submit('main', 'next', {});

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('main').note).toBe(PAGE_NOTES.interrupted);
    await client.attach(nextEnd());
    expect(client.region('main').note).toBeUndefined();
  });

  test('ушёл на другой экран без связи: заметки о записи нет', async () => {
    const { client } = await interrupted();

    const routing = client.route('/assigned');
    await client.attach(nextEnd());
    await routing;

    expect(client.region('main').address).toEqual(ASSIGNED);
    expect(client.region('main').note).toBeUndefined();
  });

  test('следующее действие «могла записаться» не снимает: видны оба', async () => {
    const { client } = await interrupted();
    const next = nextEnd().answer(
      'createTask',
      err(ErrorDef.serialize(denied)),
    );
    await client.attach(next);
    expect(client.region('main').note).toBe(
      about(CREATE, PAGE_NOTES.unconfirmed),
    );

    await client.submit('main', 'create', { title: 'Яйца' });

    expect(client.region('main').note).toBe(DENIED_EARLIER);
  });

  /** Ответ с отказом `error` пришёл, связь пропала до разбора исхода. */
  const answeredThenBroken = async (error: DomainError) => {
    const end = answered()
      .answer('createTask', err(ErrorDef.serialize(error)))
      .hold('createTask');
    const t = await listed(end);
    const sending = t.client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    end.release('createTask');
    end.drop();
    await sending;
    return t;
  };

  const arrived = [
    {
      name: 'отказ приложения остаётся своим текстом',
      error: denied,
      offlineNote: ErrorText.of(denied).summary,
      fresh: ErrorText.of(denied).summary,
    },
    {
      name: 'ключ занят другим входом — «могла записаться»',
      error: CoreErrors.REQUEST_CONFLICT.make({
        requestId: 'draft-5',
        reason: 'input',
      }),
      offlineNote: about(CREATE, PAGE_NOTES.unconfirmedOffline),
      fresh: about(CREATE, FORM_TEXTS.superseded),
    },
    {
      name: 'SERVER_INTERNAL от сервера о записи не говорит — ветка обрыва',
      error: CoreErrors.SERVER_INTERNAL.make(),
      offlineNote: about(CREATE, PAGE_NOTES.interruptedAct),
      fresh: about(CREATE, PAGE_NOTES.unconfirmed),
    },
  ];

  test.each(arrived)(
    'отказ пришёл, и связь пропала: $name',
    async ({ error, offlineNote, fresh }) => {
      const { client, faults } = await answeredThenBroken(error);

      expect(client.region('main')).toMatchObject({
        status: 'ready',
        stale: offline,
        note: offlineNote,
      });
      await client.attach(nextEnd());

      expect(client.region('main').note).toBe(fresh);
      expect(faults).toEqual([]);
    },
  );

  test('SERVER_INTERNAL при живой связи — его текст и «проверь», а не ветка обрыва', async () => {
    const error = CoreErrors.SERVER_INTERNAL.make();
    const end = answered().answer('createTask', err(ErrorDef.serialize(error)));
    const { client } = await listed(end);

    await client.submit('main', 'create', { title: 'Хлеб' });

    expect(client.region('main')).toMatchObject({
      note: about(
        CREATE,
        `${ErrorText.of(error).summary}. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`,
      ),
      check: true,
    });
  });

  test('показанный отказ остаётся и после обрыва с перечитыванием', async () => {
    const end = answered().answer(
      'createTask',
      err(ErrorDef.serialize(denied)),
    );
    const { client } = await listed(end);
    await client.submit('main', 'create', { title: 'Хлеб' });
    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);

    end.drop();
    await client.attach(nextEnd());

    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
  });

  test('attach при живом конце — прежний закрыт, обрыв один раз; экземпляры перечитаны по новому', async () => {
    const { client, end } = await listed();
    const end2 = nextEnd();

    await client.attach(end2);

    expect(end.breaks).toBe(1);
    expect(end.afterBreak).toEqual([]);
    expect(end2.watches()).toHaveLength(1);
    expect(client.region('main').view?.revision).toBe(2);
    expect(client.region('main').stale).toBeUndefined();
  });

  test('контекст нового hello — в виде восстановленных экземпляров', async () => {
    const { client, end } = await listed();
    end.drop();

    await client.attach(nextEnd({ ...CONTEXT, readOnly: true }));

    expect(client.region('main').view?.context).toMatchObject({
      readOnly: true,
    });
  });

  test('сообщения по прежнему концу после attach — без действия: ни сигнала, ни уведомления', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd();
    await client.attach(end2);
    const calls = end2.calls().length;

    end.emit(signalOf(watchOf(end2, LIST_ID), 'e-1'));
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end2.flush();

    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('main').view?.revision).toBe(2);
    expect(end2.calls()).toHaveLength(calls);
    expect(client.inbox().get()).toEqual([]);
  });

  test('уведомление с тем же ключом по новому концу — отсеяно: отсев переживает переподключение', async () => {
    const { client, end } = tab();
    end.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end.flush();
    end.drop();
    const end2 = nextEnd();
    await client.attach(end2);

    end2.emit(noteOf(ASSIGNED_NOTE, 'Сыр', 'e-1'));
    await end2.flush();

    expect(client.inbox().get()).toHaveLength(1);
  });

  test('stale offline — только у непустой области: на каждом значении журнала обеих областей', async () => {
    const { client, end } = await listed();
    await client.submit('main', 'open', { taskId: TASK_B });
    const seen: PageViewState[] = [];
    for (const region of ['main', 'side'] as const) {
      client.source(region).subscribe((state) => {
        seen.push(state);
      });
    }

    end.drop();
    await client.openLink({ screen: 'нет/такого', params: {} });
    const routing = client.route('/assigned');
    await end.flush();
    await client.attach(nextEnd());
    await routing;

    expect(seen.some((state) => state.stale === offline)).toBe(true);
    const marked = seen.filter((state) => state.stale === offline);
    expect(marked.map((state) => state.status)).not.toContain('empty');
    expect(client.region('side')).toEqual({
      status: 'empty',
      refreshing: false,
      note: PAGE_NOTES.notFound,
      issues: [],
    });
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: ASSIGNED,
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('attach при живом конце, пока удержан вызов загрузки: область готова без пометки, по новому концу одно чтение', async () => {
    const { client, end } = await listed();
    end.hold('listTasks');
    const retrying = client.retry('main');
    await end.flush();
    const end2 = nextEnd();

    await client.attach(end2);
    await retrying;

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(end2.names()).toEqual(['listTasks']);
  });

  test('attach, пока грузится код экрана: до конца перечитывания — пометка, действия отключены; после — контекст нового hello', async () => {
    const { codes, release } = holdable();
    const end = new StubEnd().answer('listTasks', ok(TASKS));
    const { client } = tab(end, codes);
    const routing = client.route('/');
    const end2 = nextEnd({ ...CONTEXT, readOnly: true })
      .answer('createTask', ok({ taskId: TASK_A }))
      .hold('listTasks');
    await client.attach(end2);
    release();
    await end2.flush();
    end2.release('listTasks');
    end2.hold('listTasks');
    await end2.flush();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: offline,
      refreshing: true,
    });
    expect(await client.submit('main', 'create', { title: 'Яйца' })).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
    expect(end2.names()).toEqual(['listTasks', 'listTasks']);
    end2.release('listTasks');
    await routing;

    expect(client.region('main').view?.context).toMatchObject({
      readOnly: true,
    });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('attach к концу, оборванному до подписки: переход ждёт, вызовов и defect нет; следующий attach открывает его', async () => {
    const { client, end, observer } = await listed();
    end.drop();
    const routing = client.route('/assigned');
    const broken = new BrokenEnd();

    await client.attach(broken);

    expect(await soon(routing, broken)).toBe('ждёт');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: ASSIGNED,
      stale: offline,
    });
    expect([...broken.sent, ...broken.afterBreak]).toEqual([]);
    expect(observer.kinds()).not.toContain('defect');
    const end3 = nextEnd();
    await client.attach(end3);
    expect(await soon(routing, end3)).toBe('разрешён');
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(end3.names()).toEqual(['listAssignedTasks']);
  });

  test('обрыв во время восстановления: пометка остаётся; следующий attach — готово, одно чтение по новому концу', async () => {
    const { client, end } = await listed();
    end.drop();
    const end2 = nextEnd().hold('listTasks');
    const attaching = client.attach(end2);
    await end2.flush();

    end2.drop();
    await attaching;
    expect(client.region('main')).toMatchObject({ stale: offline });
    const end3 = nextEnd();
    await client.attach(end3);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(end3.names()).toEqual(['listTasks']);
  });

  test('переход во время восстановления со сломанным кодом: сбой восстановления область не очищает — в журнале нет empty', async () => {
    const { codes, broken } = breakable();
    const { client, end } = tab(undefined, codes);
    await client.route('/');
    end.drop();
    broken.add(TaskListScreenDef.name);
    const log = journal(client, 'main');

    const attaching = client.attach(nextEnd());
    const routing = client.route('/assigned');
    await attaching;
    await routing;

    expect(statuses(log)).not.toContain('empty');
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: ASSIGNED,
    });
  });

  /** Права, по которым список открывается заново: другой вид контекста. */
  const renewed = {
    kind: 'context',
    context: { ...CONTEXT, subject: { uuid: SUBJECT_ID, roles: ['admin'] } },
  } as const;

  /** Список открыт; следующее чтение списка удержано. */
  const holding = async () => {
    const t = await listed();
    const view = t.client.region('main').view;
    t.end.hold('listTasks');
    return { ...t, view };
  };

  /** Обрыв посреди чтения: прежний вид на месте, «без связи», не отказ. */
  const expectKept = (client: PageClient, view: unknown) => {
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: offline,
      refreshing: false,
    });
    expect(client.region('main').view).toStrictEqual(view as never);
  };

  /** Следующее соединение перечитывает экран. */
  const expectReread = async (client: PageClient, next = nextEnd()) => {
    await client.attach(next);
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(next.names()).toEqual(['listTasks']);
  };

  test('обрыв посреди перечитывания по новым правам: прежний вид, не отказ; attach перечитывает', async () => {
    const { client, end, view } = await holding();
    const log = journal(client, 'main');
    const applying = end.deliver(renewed);
    await end.flush();

    end.drop();
    await applying;

    expectKept(client, view);
    expect(statuses(log)).not.toContain('refused');
    await expectReread(client);
  });

  /** Отправка с отказом `error`, обрыв раньше перечитывания области. */
  const unread = async (error: DomainError) => {
    const end = answered().answer('createTask', err(ErrorDef.serialize(error)));
    const t = await listed(end);
    const view = t.client.region('main').view;
    end.hold('listTasks');
    const sending = t.client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    end.drop();
    await sending;
    return { ...t, view };
  };

  const stale = CoreErrors.VERSION_CONFLICT.make({
    aggregate: 'task',
    uuid: TASK_A,
  });
  const taken = CoreErrors.REQUEST_CONFLICT.make({
    requestId: 'draft-5',
    reason: 'input',
  });

  test('обрыв посреди восстановления после конфликта версий: свежие — когда вернётся связь, потом «подставлены»', async () => {
    const { client, view } = await unread(stale);

    expectKept(client, view);
    expect(client.region('main').note).toBe(PAGE_NOTES.conflictOffline);
    await expectReread(client);
    expect(client.region('main').note).toBe(FORM_TEXTS.conflict);
  });

  test('обрыв раньше перечитывания после input: слова — «когда вернётся связь», потом прежние', async () => {
    const { client, view } = await unread(taken);

    expectKept(client, view);
    expect(client.region('main').note).toBe(
      about(CREATE, PAGE_NOTES.unconfirmedOffline),
    );
    await expectReread(client);
    expect(client.region('main')).toMatchObject({
      note: about(CREATE, FORM_TEXTS.superseded),
      check: true,
    });
  });

  test('нажатие без связи не отменяет заметку после перечитывания', async () => {
    const { client } = await unread(stale);

    await client.submit('main', 'create', { title: 'Хлеб' });
    await expectReread(client);

    expect(client.region('main').note).toBe(FORM_TEXTS.conflict);
  });

  test('переход на другой экран без связи заметку конфликта отменяет', async () => {
    const { client } = await unread(stale);

    const routing = client.route('/assigned');
    await client.attach(nextEnd());
    await routing;

    expect(client.region('main').address).toEqual(ASSIGNED);
    expect(client.region('main').note).toBeUndefined();
  });

  const causes = [
    {
      cause: 'конфликта версий',
      error: stale,
      offlineNote: PAGE_NOTES.conflictOffline,
      fresh: FORM_TEXTS.conflict,
      refused: PAGE_NOTES.unsaved,
    },
    {
      cause: 'input',
      error: taken,
      offlineNote: about(CREATE, PAGE_NOTES.unconfirmedOffline),
      fresh: about(CREATE, FORM_TEXTS.superseded),
      refused: undefined,
    },
  ];

  /**
   * Отправка с отказом `error` на связи; следующее чтение списка удержано,
   * ответом на него будет `read`.
   */
  const rereading = async (error: DomainError, read?: Answer) => {
    const end = answered().answer('createTask', err(ErrorDef.serialize(error)));
    const t = await listed(end);
    if (read !== undefined) end.answer('listTasks', read);
    end.hold('listTasks');
    const sending = t.client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    return { ...t, sending };
  };

  /** Отказ в чтении вместо списка. */
  const forbidden = err(ErrorDef.serialize(denied));

  describe.each(causes)(
    'заметка о перечитывании после $cause',
    ({ error, offlineNote, fresh, refused }) => {
      /** Вместо экрана — отказ: «свежие подставлены» не пишется, сомнения нет. */
      const expectRefusal = (client: PageClient) => {
        expect(client.region('main').status).toBe('refused');
        expect(client.region('main').note).toBe(refused);
        expect(client.region('main').check).toBeUndefined();
      };

      /** Открыт другой экран, заметки прежнего на нём нет. */
      const expectElsewhere = (client: PageClient) => {
        expect(client.region('main').address).toEqual(ASSIGNED);
        expect(client.region('main').note).toBeUndefined();
      };

      test('пока читается при живой связи, слов «без связи» нет', async () => {
        const { client, end, sending } = await rereading(error);

        expect(client.region('main').note).not.toBe(offlineNote);
        end.release('listTasks');
        await sending;
        expect(client.region('main').note).toBe(fresh);
      });

      test('чтение на связи вернуло отказ — о свежих данных ни слова', async () => {
        const { client, end, sending } = await rereading(error, forbidden);

        end.release('listTasks');
        await sending;

        expectRefusal(client);
      });

      test('обрыв, чтение по новой связи вернуло отказ — о свежих данных ни слова', async () => {
        const { client } = await unread(error);

        await client.attach(nextEnd().answer('listTasks', forbidden));

        expectRefusal(client);
      });

      test('переход во время чтения на связи — заметки нет', async () => {
        const { client, end, sending } = await rereading(error);

        await client.route('/assigned');
        end.release('listTasks');
        await sending;

        expectElsewhere(client);
      });

      test('переход во время чтения, затем обрыв — заметки нет', async () => {
        const { client, end, sending } = await rereading(error);

        await client.route('/assigned');
        end.drop();
        await sending;

        expectElsewhere(client);
        await client.attach(nextEnd());
        expectElsewhere(client);
      });

      test('второй обрыв до конца перечитывания: текст «без связи», после следующей связи — обычный', async () => {
        const { client } = await unread(error);
        const second = nextEnd().hold('listTasks');
        const attaching = client.attach(second);
        await second.flush();

        second.drop();
        await attaching;

        expect(client.region('main').note).toBe(offlineNote);
        await expectReread(client);
        expect(client.region('main').note).toBe(fresh);
      });
    },
  );

  test('команда в пути → смена прав → обрыв: context нового соединения применён', async () => {
    const end = answered().hold('createTask');
    const { client } = await listed(end);
    const sending = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    const waiting = end.deliver(renewed);
    await end.flush();
    end.drop();
    await Promise.all([waiting, sending]);
    const next = nextEnd();
    await client.attach(next);

    await next.deliver(renewed);

    expect(client.session().get().context).toEqual(renewed.context);
    expect(next.names()).toEqual(['listTasks', 'listTasks']);
  });

  test('выбор, сделанный во время перечитывания по новым правам, цел', async () => {
    const { client, end } = await holding();
    const applying = end.deliver(renewed);
    await end.flush();
    const before = client.snapshot().main;
    await client.local('main', 'toggle', { taskId: TASK_A });
    const chosen = client.snapshot().main;
    expect(chosen).not.toEqual(before);

    end.release('listTasks');
    await applying;

    expect(client.snapshot().main?.state).toEqual(chosen?.state);
  });

  test('обрыв при перечитывании по сигналу: прежний вид; attach перечитывает', async () => {
    const { client, end, view } = await holding();
    const log = journal(client, 'main');
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();

    end.drop();
    await end.flush();

    expectKept(client, { ...(view as InstanceView), behind: 'retrying' });
    expect(statuses(log)).not.toContain('refused');
    await expectReread(client);
  });

  test('обрыв при перечитывании после команды: прежний вид и исход команды; attach перечитывает', async () => {
    const end = answered();
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    const view = client.region('main').view;
    const log = journal(client, 'main');
    end.hold('listTasks');
    const confirming = client.confirm('main');
    await end.flush();

    end.drop();
    expect(await confirming).toMatchObject({ kind: 'stayed' });
    await end.flush();

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: offline,
      refreshing: false,
    });
    expect(client.region('main').view?.data).toStrictEqual(view?.data);
    expect(statuses(log)).not.toContain('refused');
    await expectReread(client);
  });

  test('права сняты, обрыв посреди перечитывания: после attach — отказ', async () => {
    const { client, end, view } = await holding();
    const applying = end.deliver(renewed);
    await end.flush();
    end.drop();
    await applying;
    expectKept(client, view);

    await client.attach(
      nextEnd().answer('listTasks', err(ErrorDef.serialize(denied))),
    );

    expect(client.region('main')).toMatchObject({ status: 'refused' });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('отказ сервера до обрыва остаётся отказом', async () => {
    const { client, end } = await listed();
    end.answer('listTasks', err(ErrorDef.serialize(denied)));
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    expect(client.region('main').status).toBe('refused');

    end.drop();
    await end.flush();

    expect(client.region('main')).toMatchObject({
      status: 'refused',
      stale: offline,
    });
  });
});

// Три области: основная, боковая и модальная. Куда открыть переход, решает
// приложение страниц (`placements`) и умолчание по положению; закрывает область
// человек (`close`), выход из экрана области и уход из временной области
// переходом. Состав областей — в ссылке (`url()`, `route`).

const CARD_IN_MODAL: readonly PagePlacement[] = [
  { screen: TaskCardScreenDef, region: 'modal' },
];
const CARD_LINK = { screen: CARD_ID, params: { taskId: TASK_A } };
const EMPTY_REGION: PageViewState = {
  status: 'empty',
  refreshing: false,
  issues: [],
};

/** Конец со всеми ответами, которые нужны сценариям трёх областей. */
const answered = () =>
  new StubEnd()
    .answer('listTasks', ok(TASKS))
    .answer('listAssignedTasks', ok([]))
    .answer('assignTask', ok({}))
    .answer('createTask', ok({ taskId: TASK_A }))
    .answer('completeTasks', ok({}));

/**
 * Список в `main`, карточка Молока в `modal` (по объявлению), поручения в
 * `side` (по умолчанию для ссылки).
 */
const layered = async (end = answered(), placements = CARD_IN_MODAL) => {
  const t = tab(end, undefined, placements);
  await t.client.route('/');
  await t.client.submit('main', 'open', { taskId: TASK_B });
  await t.client.openLink(ASSIGNED);
  return t;
};

/** URL со вложенной карточкой A в боковой области. */
const SIDE_CARD_URL = `/?_side=${encodeURIComponent(`/todo/taskCard?taskId=${TASK_A}`)}`;

describe('PageClient — три области', () => {
  test('три области вместе: независимые источники, три записи снимка, три подписки', async () => {
    const { client, end } = await layered();

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('modal').view?.screen).toBe(CARD_ID);
    expect(Object.keys(client.snapshot()).sort()).toEqual([
      'main',
      'modal',
      'side',
    ]);
    expect(end.watches()).toHaveLength(3);
    const before = {
      side: client.region('side'),
      modal: client.region('modal'),
    };

    await client.local('main', 'toggle', { taskId: TASK_A });

    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('side')).toBe(before.side);
    expect(client.region('modal')).toBe(before.modal);
    expect(client.source('modal')).toBe(client.source('modal'));
    expect(client.source('modal')).not.toBe(client.source('side'));
  });

  test('без объявлений открыть — в side, окно не тронуто', async () => {
    const { client } = await listed(answered());

    await client.submit('main', 'open', { taskId: TASK_B });

    expect(client.region('side').view?.screen).toBe(CARD_ID);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });

  test('с объявлением карточки в окне открыть — в modal, side не тронута', async () => {
    const { client } = tab(answered(), undefined, CARD_IN_MODAL);
    await client.route('/');
    const side = journal(client, 'side');

    await client.submit('main', 'open', { taskId: TASK_B });

    expect(client.region('modal').view?.data).toMatchObject({
      uuid: TASK_B,
      title: 'Молоко',
    });
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(side).toHaveLength(1);
  });

  test('второй переход в окно — прежний экземпляр окна закрыт', async () => {
    const { client, end } = tab(answered(), undefined, CARD_IN_MODAL);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    const card = watchOf(end, CARD_ID);

    await client.submit('main', 'open', { taskId: TASK_A });

    expect(client.region('modal').view?.data).toMatchObject({ title: 'Хлеб' });
    expect(end.unwatches()).toEqual([card]);
  });

  test('ссылка уведомления на карточку при card: modal — открывается в окне', async () => {
    const end = answered();
    const { client } = tab(end, undefined, CARD_IN_MODAL);
    await client.route('/');
    end.emit({
      kind: 'notification',
      notification: ASSIGNED_NOTE,
      data: { title: 'Сыр' },
      links: [CARD_LINK],
      eventId: 'e-1',
    });
    await end.flush();
    const link = client.inbox().get()[0]?.links[0];
    if (link === undefined) throw new Error('в уведомлении нет ссылки');

    await client.openLink(link);

    expect(client.region('modal').view?.screen).toBe(CARD_ID);
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('ссылка на экран без объявления — в side, как раньше', async () => {
    const { client } = tab(answered(), undefined, CARD_IN_MODAL);
    await client.route('/');

    await client.openLink(ASSIGNED);

    expect(client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });
});

describe('PageClient.close — закрытие области', () => {
  test.each([
    ['side', ASSIGNED_ID],
    ['modal', CARD_ID],
  ] as const)(
    'close(%s): область пуста без заметки, экземпляр закрыт, снимок без записи, остальные не тронуты',
    async (region, screen) => {
      const { client, end } = await layered();
      const log = journal(client, region);
      const others = (['main', 'side', 'modal'] as const).filter(
        (name) => name !== region,
      );
      const before = others.map((name) => [name, client.region(name)] as const);

      client.close(region);

      expect(client.region(region)).toEqual(EMPTY_REGION);
      expect(statuses(log)).toEqual(['ready', 'empty']);
      expect(end.unwatches()).toEqual([watchOf(end, screen)]);
      expect(Object.keys(client.snapshot())).not.toContain(region);
      for (const [name, state] of before) {
        expect(client.region(name)).toBe(state);
      }
    },
  );

  test('close пустой области — без броска, область пуста', async () => {
    const { client } = await listed(answered());

    client.close('modal');
    client.close('side');

    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('закрытая область не помнит экрана: повторное открытие — с начального состояния', async () => {
    const { client } = tab(answered(), undefined, [
      { screen: TaskListScreenDef, region: 'side' },
    ]);
    await client.route('/');
    await client.openLink(LIST);
    await client.local('side', 'toggle', { taskId: TASK_A });
    expect(client.region('side').view?.state).toEqual({ selected: [TASK_A] });

    client.close('side');
    await client.openLink(LIST);

    expect(client.region('side').view?.state).toEqual({ selected: [] });
    expect(client.region('side').view?.revision).toBe(1);
  });

  test('закрытие во время загрузки: область пуста, опоздавший экземпляр закрыт и не оживает', async () => {
    const end = answered().hold('listAssignedTasks');
    const { client } = tab(end, undefined, [
      { screen: AssignedTasksScreenDef, region: 'modal' },
    ]);
    await client.route('/');
    const opening = client.openLink(ASSIGNED);
    expect(client.region('modal').status).toBe('loading');

    client.close('modal');

    expect(client.region('modal')).toEqual(EMPTY_REGION);
    end.release('listAssignedTasks');
    await opening;
    await end.flush();
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(end.unwatches()).toEqual([watchOf(end, ASSIGNED_ID)]);
  });

  test('закрытие снимает ожидающее подтверждение: после close и повторного открытия подтверждать нечего', async () => {
    const { client } = tab(answered(), undefined, [
      { screen: TaskListScreenDef, region: 'side' },
    ]);
    await client.route('/');
    await client.openLink(LIST);
    await client.local('side', 'toggle', { taskId: TASK_A });
    await client.submit('side', 'completeSelected', {});
    expect(client.region('side').confirm).toBeDefined();

    client.close('side');

    expect(client.region('side')).toEqual(EMPTY_REGION);
    await client.openLink(LIST);
    expect(client.region('side').confirm).toBeUndefined();
    expect(await client.confirm('side')).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
  });

  test('закрытие снимает замечания: у пустой области их нет, после повторного открытия тоже', async () => {
    const { client } = tab(answered(), undefined, [
      { screen: TaskListScreenDef, region: 'side' },
    ]);
    await client.route('/');
    await client.openLink(LIST);
    await client.submit('side', 'create', { title: '' });
    expect(client.region('side').issues).toHaveLength(1);

    client.close('side');

    expect(client.region('side')).toEqual(EMPTY_REGION);
    await client.openLink(LIST);
    expect(client.region('side').issues).toEqual([]);
  });

  test('отложенный переход в закрываемую область вытеснен: его промис разрешён, после attach область пуста', async () => {
    const end = answered();
    const { client } = tab(end, undefined, CARD_IN_MODAL);
    await client.route('/');
    end.drop();
    const opening = client.openLink(CARD_LINK);
    expect(await soon(opening, end)).toBe('ждёт');

    client.close('modal');

    expect(await soon(opening, end)).toBe('разрешён');
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    await client.attach(nextEnd());
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });
});

describe('PageClient — выход из экрана области и уход из окна', () => {
  test.each([
    ['modal', [{ screen: AssignedTasksScreenDef, region: 'modal' }]],
    ['side', undefined],
  ] as const)(
    'выход из экрана в %s: область пуста с заметкой из exits, main не тронута',
    async (region, placements) => {
      const { client } = tab(answered(), undefined, placements);
      await client.route('/');
      await client.openLink(ASSIGNED);
      expect(client.region(region).view?.screen).toBe(ASSIGNED_ID);
      const main = client.region('main');

      const outcome = await client.submit(region, 'close', {});

      expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
      expect(client.region(region)).toEqual({
        ...EMPTY_REGION,
        note: 'Поручения просмотрены',
      });
      expect(client.region('main')).toBe(main);
    },
  );

  test('уход из окна переходом: назначение открывается раньше, окно очищается после; side остаётся', async () => {
    const end = answered();
    const { client } = await layered(end);
    end.hold('listTasks');

    const going = client.submit('modal', 'back', {});
    await end.flush();

    expect(client.region('main').status).toBe('loading');
    expect(client.region('modal').view?.screen).toBe(CARD_ID);
    end.release('listTasks');
    await going;

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(end.unwatches()).toContain(watchOf(end, CARD_ID));
  });

  test('уход из side тем же переходом — side остаётся карточкой (область не временная)', async () => {
    const { client } = tab(answered(), undefined, [
      { screen: TaskCardScreenDef, region: 'side' },
    ]);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });

    await client.submit('side', 'back', {});

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side').view?.screen).toBe(CARD_ID);
  });

  test('переход внутри окна на объявленный для окна экран — замена на месте, main не тронута', async () => {
    const { client, end } = tab(answered(), undefined, [
      { screen: TaskCardScreenDef, region: 'modal' },
      { screen: TaskListScreenDef, region: 'modal' },
    ]);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    const main = client.region('main');

    await client.submit('modal', 'back', {});

    expect(client.region('modal').view?.screen).toBe(LIST_ID);
    expect(client.region('main')).toBe(main);
    expect(end.unwatches()).toEqual([watchOf(end, CARD_ID)]);
  });

  test('окно не блокирует остальные области: действие main исполняется при открытом окне', async () => {
    const { client, end } = await layered();

    const outcome = await client.submit('main', 'create', { title: 'Хлеб' });

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(end.names()).toContain('createTask');
    expect(client.region('modal').view?.screen).toBe(CARD_ID);
  });

  test('исход ушедшего экземпляра: окно закрыто до ответа — исход вызывающему, область не тронута', async () => {
    const end = answered().hold('assignTask');
    const { client } = await layered(end);
    const log = journal(client, 'modal');

    const acting = client.submit('modal', 'assign', {
      assigneeId: testUuid(2),
    });
    await end.flush();
    client.close('modal');
    end.release('assignTask');
    const outcome = await acting;
    await end.flush();

    expect(outcome.kind).toBe('stayed');
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(statuses(log)).toEqual(['ready', 'empty']);
  });
});

describe('PageClient — три области: обрыв, восстановление, сигналы', () => {
  test('обрыв: у каждой непустой области stale offline, журнал каждой это видит', async () => {
    const { client, end } = await layered();
    const logs = (['main', 'side', 'modal'] as const).map((name) =>
      journal(client, name),
    );

    end.drop();
    await end.flush();

    for (const name of ['main', 'side', 'modal'] as const) {
      expect(client.region(name)).toMatchObject({
        status: 'ready',
        stale: 'offline',
      });
    }
    for (const log of logs) {
      expect(log.at(-1)?.stale).toBe('offline');
      expect(log.length).toBeGreaterThan(1);
    }
  });

  test('обрыв: пустая область (окно) пометки не получает', async () => {
    const { client, end } = await listed(answered());
    await client.openLink(ASSIGNED);

    end.drop();
    await end.flush();

    expect(client.region('main').stale).toBe('offline');
    expect(client.region('side').stale).toBe('offline');
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });

  test('переход в окно без связи: окно в loading с пометкой, вызовов нет; после attach — окно открыто по новому концу', async () => {
    const end = answered();
    const { client, observer } = tab(end, undefined, CARD_IN_MODAL);
    await client.route('/');
    end.drop();

    const opening = client.openLink(CARD_LINK);

    expect(await soon(opening, end)).toBe('ждёт');
    expect(client.region('modal')).toMatchObject({
      status: 'loading',
      address: CARD_LINK,
      stale: 'offline',
    });
    expect(end.afterBreak).toEqual([]);
    expect(observer.kinds()).not.toContain('defect');
    const next = nextEnd();
    await client.attach(next);
    expect(await soon(opening, next)).toBe('разрешён');
    expect(client.region('modal')).toMatchObject({ status: 'ready' });
    expect(client.region('modal').view?.data).toMatchObject({ uuid: TASK_A });
    expect(client.region('modal').stale).toBeUndefined();
  });

  test('восстановление: после attach три экземпляра перечитаны по новому концу, пометки сняты, подписки на все три', async () => {
    const { client, end } = await layered();
    end.drop();
    const next = nextEnd();

    await client.attach(next);

    for (const name of ['main', 'side', 'modal'] as const) {
      const state = client.region(name);
      expect(state).toMatchObject({ status: 'ready', refreshing: false });
      expect(state.view?.revision).toBe(2);
      expect(state.stale).toBeUndefined();
    }
    expect(client.region('modal').view?.screen).toBe(CARD_ID);
    expect(next.watches()).toHaveLength(3);
    expect(next.names().sort()).toEqual([
      'listAssignedTasks',
      'listTasks',
      'listTasks',
    ]);
    expect(next.unwatches()).toEqual([]);
    expect(end.afterBreak).toEqual([]);
  });

  test('сигнал по адресу карточки: перечитывается только окно; промис ждёт и его; чужие области не трогает', async () => {
    const end = answered();
    const { client } = await layered(end);
    end.hold('listTasks');

    const delivered = end.deliver(signalOf(watchOf(end, CARD_ID), 'e-1'));

    expect(client.region('modal').refreshing).toBe(true);
    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('side').refreshing).toBe(false);
    expect(await soon(delivered, end)).toBe('ждёт');
    end.release('listTasks');
    await delivered;
    expect(client.region('modal')).toMatchObject({ refreshing: false });
    expect(client.region('modal').view?.revision).toBe(2);
    expect(client.region('main').view?.revision).toBe(1);
    expect(client.region('side').view?.revision).toBe(1);
  });
});

describe('PageClient.resume — три области', () => {
  test('снимок трёх областей — три области восстановлены, подписки на все три', async () => {
    const first = await layered();
    const snapshot = first.client.snapshot();
    expect(Object.keys(snapshot).sort()).toEqual(['main', 'modal', 'side']);
    expect(JSON.parse(JSON.stringify(snapshot))).toStrictEqual(snapshot);
    const second = tab(answered());

    await second.client.resume(snapshot);

    expect(second.client.region('main').view?.screen).toBe(LIST_ID);
    expect(second.client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(second.client.region('modal').view?.screen).toBe(CARD_ID);
    expect(second.client.region('modal').view?.data).toMatchObject({
      title: 'Молоко',
    });
    expect(second.end.watches()).toHaveLength(3);
  });

  test.each([
    { name: 'число', modal: 42 },
    { name: 'адрес-строка', modal: { address: 'мусор', revision: 1 } },
    {
      name: 'чужой экран',
      modal: { address: { screen: 'нет/такого', params: {} }, revision: 1 },
    },
  ])(
    'окно снимка — $name: окно пусто, main и side целы, без броска',
    async ({ modal }) => {
      const first = await layered();
      const second = tab(answered());

      await second.client.resume({ ...first.client.snapshot(), modal });

      expect(second.client.region('modal')).toEqual(EMPTY_REGION);
      expect(second.client.region('main').view?.screen).toBe(LIST_ID);
      expect(second.client.region('side').view?.screen).toBe(ASSIGNED_ID);
    },
  );

  test('мусор в main — вход start; side и окно восстановлены', async () => {
    const first = await layered();
    const second = tab(answered());

    await second.client.resume({ ...first.client.snapshot(), main: 42 });

    expect(second.client.region('main').view?.address).toEqual(LIST);
    expect(second.client.region('side').view?.screen).toBe(ASSIGNED_ID);
    expect(second.client.region('modal').view?.screen).toBe(CARD_ID);
  });

  test('resume без связи отложен: main в loading с пометкой, вызовов нет; после attach — вход start', async () => {
    const { client, end } = tab(answered());
    end.drop();

    const resuming = client.resume(42);

    expect(await soon(resuming, end)).toBe('ждёт');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      stale: 'offline',
    });
    expect(end.afterBreak).toEqual([]);
    const next = nextEnd();
    await client.attach(next);
    expect(await soon(resuming, next)).toBe('разрешён');
    expect(client.region('main').view?.address).toEqual(LIST);
  });
});

describe('PageClient.route — состав областей в ссылке', () => {
  test('/?_side=<карточка> — main по умолчанию и карточка в side', async () => {
    const { client, end } = tab(answered());

    await client.route(SIDE_CARD_URL);

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(client.region('side').view?.address).toEqual(CARD_LINK);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(end.watches()).toHaveLength(2);
  });

  test('_modal по умолчанию пропущен: окно не открывается', async () => {
    const { client } = tab(answered());
    const modal = encodeURIComponent('/assigned');

    await client.route(`/?_modal=${modal}`);

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('следующий route без _side оставляет side: области вне ссылки не трогаются', async () => {
    const { client } = tab(answered());
    await client.route(SIDE_CARD_URL);
    const side = client.region('side');

    await client.route('/assigned');

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(client.region('side')).toBe(side);
  });

  test('_side неразборчив: main открыт, side пуста с заметкой «не найдено»', async () => {
    const { client } = tab(answered());

    await client.route(`/?_side=${encodeURIComponent('/нет/такого')}`);

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(client.region('side')).toEqual({
      ...EMPTY_REGION,
      note: PAGE_NOTES.notFound,
    });
  });

  test('_side со значением параметра не по схеме — side пуста с заметкой, main открыт', async () => {
    const { client } = tab(answered());

    await client.route(
      `/?_side=${encodeURIComponent('/todo/taskCard?taskId=не-uuid')}`,
    );

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side')).toEqual({
      ...EMPTY_REGION,
      note: PAGE_NOTES.notFound,
    });
  });

  test('внешняя ссылка неразборчива: вход start с заметкой, область из ссылки не открывается', async () => {
    const { client } = tab(answered());

    await client.route(`/нет${SIDE_CARD_URL.slice(1)}`);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('код экрана области не загрузился: промис отклонён только после завершения остальных открытий', async () => {
    const { codes, broken } = breakable();
    broken.add('taskCard');
    const end = answered().hold('listTasks');
    const { client } = tab(end, codes);

    const routing = client.route(SIDE_CARD_URL);

    expect(await soon(routing, end)).toBe('ждёт');
    end.release('listTasks');
    await expect(routing).rejects.toThrow('код taskCard не загрузился');
    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('side')).toMatchObject({
      status: 'empty',
      note: PAGE_NOTES.failed,
    });
  });
});

describe('PageClient.url — ссылка по состоянию областей', () => {
  test('main пуста — undefined', () => {
    expect(tab(answered()).client.url()).toBeUndefined();
  });

  test('только main — путь адреса', async () => {
    const { client } = await listed(answered());

    expect(client.url()).toBe('/');
  });

  test('список и карточка в side — ссылка с _side', async () => {
    const { client } = await listed(answered());
    await client.openLink(CARD_LINK);

    expect(client.url()).toBe(SIDE_CARD_URL);
  });

  test('страница списка и карточка — запрос main первым, затем _side', async () => {
    const { client } = await listed(answered());
    await client.submit('main', 'next', {});
    await client.openLink(CARD_LINK);

    expect(client.url()).toBe(
      `/?page=1&_side=${encodeURIComponent(`/todo/taskCard?taskId=${TASK_A}`)}`,
    );
  });

  test('окно в ссылку не попадает', async () => {
    const { client } = tab(answered(), undefined, CARD_IN_MODAL);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    expect(client.region('modal').view?.screen).toBe(CARD_ID);

    expect(client.url()).toBe('/');
  });

  test('круг url() → route в новой вкладке даёт те же адреса областей', async () => {
    const first = await listed(answered());
    await first.client.submit('main', 'next', {});
    await first.client.openLink(CARD_LINK);
    const url = first.client.url();
    if (url === undefined) throw new Error('ссылки нет');
    const second = tab(answered());

    await second.client.route(url);

    expect(second.client.region('main').address).toEqual(
      first.client.region('main').address,
    );
    expect(second.client.region('side').address).toEqual(
      first.client.region('side').address,
    );
    expect(second.client.region('modal')).toEqual(EMPTY_REGION);
  });
});

describe('PageClient — сборка с размещением', () => {
  const Stray = ScreenDef.define({
    name: 'stray',
    label: 'Чужой',
    description: 'Экран вне набора.',
    reads: [],
    data: v.object({}),
  });

  test('экран вне набора в placements — бросок сборки', () => {
    expect(() =>
      tab(undefined, undefined, [{ screen: Stray, region: 'side' }]),
    ).toThrow('PageClient:');
  });

  test('один экран дважды — бросок сборки', () => {
    expect(() =>
      tab(undefined, undefined, [
        { screen: TaskCardScreenDef, region: 'modal' },
        { screen: TaskCardScreenDef, region: 'side' },
      ]),
    ).toThrow('PageClient:');
  });
});

// Форма целиком и жест. Вход приходит готовым — от формы ядра или жеста,
// клиент его не приводит. Отвергнутый вход возвращается состоянием области
// (`issues` с полем: данные для текстового канала; введённое живёт в форме
// ядра), подтверждение — свойство действия и идёт исходом `confirm`.

/** Куда уводит регистрация, если форма так решила: отдельный экран без данных. */
const RegisteredScreenDef = ScreenDef.define({
  name: 'registered',
  label: 'Записано',
  description: 'Экран после регистрации.',
  reads: [],
  data: v.object({}),
  catches: [CoreErrors.SERVICE_UNAVAILABLE],
});

/**
 * Форма с подтверждением и полем с проверкой: учебный пример такого действия
 * не имеет. `rename` — то же без подтверждения; `register` — вызов UC, отказ
 * `TOO_MANY_OPEN` привязан к полю названия.
 */
const RewriteScreenDef = ScreenDef.define({
  name: 'rewrite',
  label: 'Переписать',
  description: 'Поле названия и подтверждение.',
  reads: [],
  data: v.object({}),
  catches: [
    { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
    { error: CoreErrors.SERVICE_UNAVAILABLE, field: 'title' },
  ],
  actions: {
    rename: {
      label: 'Переименовать',
      description: 'Название сменится без вопросов.',
      input: v.object({ title: v.pipe(v.string(), v.description('Название')) }),
    },
    register: {
      label: 'Зарегистрировать',
      description: 'Создаёт задачу с названием.',
      input: v.object({
        title: v.pipe(v.string(), v.description('Название задачи')),
      }),
      uc: CreateTaskUcDef,
      to: () => [RewriteScreenDef, RegisteredScreenDef],
    },
    rewrite: {
      label: 'Переписать',
      description: 'Название сменится.',
      input: v.object({
        title: v.pipe(
          v.string(),
          v.maxLength(5, 'Не длиннее 5 знаков'),
          v.description('Название'),
        ),
      }),
      confirm: { label: 'Переписать?', description: 'Название сменится.' },
    },
  },
  exits: {
    done: { label: 'Готово', description: 'Во вход приложения.', note: false },
  },
});

/** `readable: false` — чтение экрана не отвечает. */
class RegisteredCode extends ScreenCode<typeof RegisteredScreenDef> {
  constructor(private readonly given: { readonly readable: boolean }) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return this.given.readable
      ? ok({})
      : err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'forms' }));
  }
}

class RewriteCode extends ScreenCode<typeof RewriteScreenDef> {
  /** Регистрация уводит на отдельный экран. */
  leaves = false;
  /** Регистрация выходит из сторис — без подписи выхода. */
  quits = false;
  /** Названия, с которыми действие дошло до шага `done`. */
  readonly written: string[] = [];
  /** Версии правки, дошедшие до шага `done`: `undefined` — сверки не просили. */
  readonly versions: (number | undefined)[] = [];
  /** Переименование падает: дефект экрана у действия без операции. */
  broken = false;
  /** Следующие чтения экрана не отвечают. */
  unreadable = false;

  override readonly actions: Partial<ActionSteps<typeof RewriteScreenDef>> = {
    rewrite: {
      done: ({ input, expectedVersion }) => {
        this.written.push(input.title);
        this.versions.push(expectedVersion);
        return RewriteScreenDef.at({});
      },
    },
    rename: {
      done: ({ input, expectedVersion }) => {
        if (this.broken) throw new Error('дефект экрана');
        this.written.push(input.title);
        this.versions.push(expectedVersion);
        return RewriteScreenDef.at({});
      },
    },
    register: {
      done: () => {
        if (this.quits) return RewriteScreenDef.exits.done.with();
        return this.leaves
          ? RegisteredScreenDef.at({})
          : RewriteScreenDef.at({});
      },
    },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    if (this.unreadable) {
      return err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'forms' }));
    }
    return ok({});
  }
}

const RewriteUiModuleDef = UiModuleDef.define({
  name: 'forms',
  label: 'Формы',
  description: 'Одна форма.',
  screens: [RewriteScreenDef, RegisteredScreenDef],
  stories: [],
});

const RewriteSetDef = UiSetDef.define({
  name: 'rewriteUi',
  label: 'Набор формы',
  description: 'Локальный экран формы с подтверждением.',
  app: ExampleAppDef,
  modules: [RewriteUiModuleDef],
});

const RewriteAppDef = UiAppDef.define({
  name: 'rewritePages',
  label: 'Форма на страницах',
  description: 'Приложение страниц одной формы с подтверждением.',
  set: RewriteSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Форма',
      description: 'Форма с подтверждением.',
      address: RewriteScreenDef.at({}),
    },
  },
});

/**
 * Вкладка формы с подтверждением: форма открыта в `main`. `registered.broken`
 * — код экрана регистрации не загружается.
 */
const rewriting = async (
  placements: readonly PagePlacement[] = [],
  context = CONTEXT,
) => {
  const code = new RewriteCode();
  const registered: {
    readable: boolean;
    broken: boolean;
    loading?: Promise<void>;
  } = { readable: true, broken: false };
  const end = new StubEnd(context);
  const clock = new ManualPageClock();
  const client = new PageClient({
    app: RewriteAppDef,
    codes: AppCodeLoaders.of(RewriteAppDef, [
      CodeLoaders.of(RewriteUiModuleDef, [
        CodeLoader.screen(RewriteScreenDef, async () => code),
        CodeLoader.screen(RegisteredScreenDef, async () => {
          await registered.loading;
          if (registered.broken) throw new Error('код не загрузился');
          return new RegisteredCode(registered);
        }),
      ]),
    ]),
    routes: [],
    end,
    observer: new MemoryUiObserver(),
    clock,
    placements,
  });
  await client.route('/forms/rewrite');
  return { client, end, code, registered, clock };
};

/** Подставная цель жеста: помнит последнее состояние области и «роняет» на неё значение варианта. */
class DropTarget {
  state: PageViewState;

  constructor(
    private readonly client: PageClient,
    private readonly region: PageRegionName,
    private readonly action: string,
    private readonly field: string,
  ) {
    this.state = client.region(region);
    client.source(region).subscribe((state) => {
      this.state = state;
    });
  }

  /** Ревизия вида, по которому нарисована цель, уходит вместе с жестом. */
  drop(value: string) {
    return this.client.submitInput(
      this.region,
      this.action,
      { [this.field]: value },
      this.state.view?.revision ?? 0,
    );
  }
}

describe('PageClient — форма: замечания', () => {
  test('отвергнутый вход: issues с полем и текстом; вызов UC не ушёл', async () => {
    const end = answered();
    const { client } = await listed(end);

    const outcome = await client.submit('main', 'create', { title: '' });

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(client.region('main').issues).toEqual([
      { field: 'title', text: 'Название не может быть пустым' },
    ]);
    expect(end.names()).not.toContain('createTask');
  });

  test('следующий вход снимает замечания', async () => {
    const { client } = await listed(answered());
    await client.submit('main', 'create', { title: '' });

    await client.submit('main', 'create', { title: 'Хлеб' });

    expect(client.region('main').issues).toEqual([]);
  });

  test('локальное действие снимает замечания прежней формы', async () => {
    const { client } = await listed(answered());
    await client.submit('main', 'create', { title: '' });

    await client.local('main', 'toggle', { taskId: TASK_A });

    expect(client.region('main').issues).toEqual([]);
  });

  test('локальное действие отвергнуто: замечание есть, вызова UC нет', async () => {
    const { client, end } = await listed(answered());

    const outcome = await client.local('main', 'toggle', { taskId: 'нет' });

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(client.region('main').issues).toHaveLength(1);
    expect(end.names()).toEqual(['listTasks']);
  });

  test('замечания есть у области, чьё действие отвергнуто, и только у неё', async () => {
    const { client } = await layered();

    await client.submit('modal', 'assign', { assigneeId: 'не-uuid' });

    expect(client.region('modal').issues.length).toBeGreaterThan(0);
    expect(client.region('main').issues).toEqual([]);
    expect(client.region('side').issues).toEqual([]);
  });

  test('введённое и текст замечания не попадают в журнал исполнителя и в faults', async () => {
    const { client, observer, faults } = await layered();

    await client.submit('modal', 'assign', { assigneeId: 'секрет-не-uuid' });

    expect(client.region('modal').issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(observer.records)).not.toContain('секрет-не-uuid');
    expect(faults).toEqual([]);
  });

  test('подтверждение, затем отказ входа: confirm(region) показывает замечания', async () => {
    const { client, code } = await rewriting();

    const asked = await client.submit('main', 'rewrite', {
      title: 'слишком длинное',
    });

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(client.region('main').confirm).toEqual({
      action: 'rewrite',
      label: 'Переписать?',
      description: 'Название сменится.',
    });
    expect(client.region('main').issues).toEqual([]);

    const rejected = await client.confirm('main');

    expect(rejected).toMatchObject({ kind: 'rejected' });
    expect(client.region('main').issues).toEqual([
      { field: 'title', text: 'Не длиннее 5 знаков' },
    ]);
    expect(client.region('main').confirm).toBeUndefined();
    expect(code.written).toEqual([]);
  });

  test('подтверждение с верным входом: confirm(region) исполняет, подтверждение снято', async () => {
    const { client, code } = await rewriting();
    await client.submit('main', 'rewrite', { title: 'ок' });

    const done = await client.confirm('main');

    expect(done).toMatchObject({ kind: 'stayed' });
    expect(code.written).toEqual(['ок']);
    expect(client.region('main').confirm).toBeUndefined();
  });

  test('подтверждение — свойство действия: недоступное без выбора, после выбора submit даёт confirm с текстами Def, confirm исполняет', async () => {
    const { client, end } = await listed(answered());

    expect(await client.submit('main', 'completeSelected', {})).toMatchObject({
      kind: 'unavailable',
      reason: 'disabled',
    });
    await client.local('main', 'toggle', { taskId: TASK_A });

    const asked = await client.submit('main', 'completeSelected', {});

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(client.region('main').confirm).toEqual({
      action: 'completeSelected',
      label: 'Выполнить выбранные задачи?',
      description: 'Выполненную задачу нельзя вернуть в работу.',
    });
    expect(end.names()).not.toContain('completeTasks');
    expect(await client.confirm('main')).toMatchObject({ kind: 'stayed' });
    expect(end.names()).toContain('completeTasks');
  });
});

describe('PageClient.submitInput — жест: готовый вход действия', () => {
  test('значение варианта уходит как есть: карточка в side, область main не перечитана', async () => {
    const { client, end } = await listed(answered());
    const target = new DropTarget(client, 'main', 'open', 'taskId');
    const list = client.region('main');

    const outcome = await target.drop(TASK_B);

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(client.region('side').view?.address).toEqual({
      screen: CARD_ID,
      params: { taskId: TASK_B },
    });
    expect(client.region('side').view?.data).toMatchObject({
      title: 'Молоко',
    });
    expect(client.region('main')).toEqual(list);
    expect(client.region('main').view?.revision).toBe(1);
    expect(end.unwatches()).toEqual([]);
  });

  test('submit шлёт вход как есть: значение варианта проходит, подпись варианта — отказ входа', async () => {
    const { client } = await listed(answered());

    const byLabel = await client.submit('main', 'open', { taskId: 'Молоко' });

    expect(byLabel).toMatchObject({ kind: 'rejected' });
    expect(client.region('side')).toEqual(EMPTY_REGION);

    const byValue = await client.submit('main', 'open', { taskId: TASK_B });

    expect(byValue).toMatchObject({ kind: 'moved' });
    expect(client.region('side').view?.address).toEqual({
      screen: CARD_ID,
      params: { taskId: TASK_B },
    });
  });

  test('жест в окно: действие карточки в modal исполняется с готовым входом', async () => {
    const { client, end } = await layered();
    const target = new DropTarget(client, 'modal', 'assign', 'assigneeId');

    const outcome = await target.drop(testUuid(2));

    expect(outcome).toMatchObject({ kind: 'stayed' });
    expect(end.calls().find((c) => c.uc === 'assignTask')).toMatchObject({
      input: { taskId: TASK_B, assigneeId: testUuid(2) },
    });
  });

  test('устаревшая ревизия: список перечитан между захватом и броском — stale, заметка, карточка не открыта', async () => {
    const end = answered();
    const { client } = await listed(end);
    const target = new DropTarget(client, 'main', 'open', 'taskId');
    const captured = target.state.view?.revision;
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    expect(client.region('main').view?.revision).toBe(2);

    const outcome = await client.submitInput(
      'main',
      'open',
      { taskId: TASK_B },
      captured ?? 0,
    );

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(client.region('main')).toMatchObject({
      note: PAGE_NOTES.stale,
      stale: 'revision',
    });
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('цель обновилась после перечитывания — жест по свежей ревизии проходит', async () => {
    const end = answered();
    const { client } = await listed(end);
    const target = new DropTarget(client, 'main', 'open', 'taskId');
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();

    const outcome = await target.drop(TASK_B);

    expect(outcome).toMatchObject({ kind: 'moved' });
  });

  test('жест без связи: unavailable disabled, на провод ничего', async () => {
    const { client, end } = await listed(answered());
    const target = new DropTarget(client, 'main', 'open', 'taskId');
    end.drop();

    const outcome = await target.drop(TASK_B);

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'disabled' });
    expect(end.afterBreak).toEqual([]);
  });

  test('жест в закрытую область: unavailable closed', async () => {
    const { client } = await listed(answered());

    const outcome = await client.submitInput(
      'side',
      'open',
      { taskId: TASK_B },
      1,
    );

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'closed' });
    expect(client.region('side').note).toBe(PAGE_NOTES.closed);
  });

  test('жест: отказ входа — замечания есть', async () => {
    const { client } = await listed(answered());
    const target = new DropTarget(client, 'main', 'create', 'title');

    const outcome = await target.drop('');

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(client.region('main').issues).toEqual([
      { field: 'title', text: 'Название не может быть пустым' },
    ]);
  });

  test('жест на недоступное действие — unavailable disabled от ядра, вызова нет', async () => {
    const { client, end } = await listed(answered());

    const outcome = await client.submitInput('main', 'completeSelected', {}, 1);

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'disabled' });
    expect(end.names()).toEqual(['listTasks']);
  });

  test('жест на действие с подтверждением: confirm, затем confirm(region) исполняет с тем же готовым входом', async () => {
    const { client, code } = await rewriting();
    const target = new DropTarget(client, 'main', 'rewrite', 'title');

    const asked = await target.drop('ок');

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(client.region('main').confirm).toMatchObject({
      action: 'rewrite',
      input: { title: 'ок' },
    });
    expect(code.written).toEqual([]);
    expect(await client.confirm('main')).toMatchObject({ kind: 'stayed' });
    expect(code.written).toEqual(['ок']);
  });

  test('жест по действию окна, пока main грузится: исход окна, main не тронута', async () => {
    const end = answered();
    const { client } = await layered(end);
    end.hold('listAssignedTasks');
    const routing = client.route('/assigned');
    expect(client.region('main').status).toBe('loading');
    const target = new DropTarget(client, 'modal', 'assign', 'assigneeId');

    const outcome = await target.drop(testUuid(2));

    expect(outcome).toMatchObject({ kind: 'stayed' });
    expect(client.region('main').status).toBe('loading');
    end.release('listAssignedTasks');
    await routing;
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
  });
});

/** Ключи повтора вызовов UC `uc` по порядку отправки. */
const keysOf = (end: StubEnd, uc: string): (string | undefined)[] =>
  end
    .calls()
    .filter((call) => call.uc === uc)
    .map((call) => ('requestId' in call ? call.requestId : undefined));

describe('PageClient — провод формы: ключ повтора и версия правки', () => {
  test('submit с requestId формы: вызов UC несёт этот ключ, а не новый из генератора', async () => {
    const { client, end } = await listed(answered());

    await client.submit('main', 'create', { title: 'Хлеб' }, undefined, {
      requestId: 'draft-1',
    });

    expect(end.calls().find((c) => c.uc === 'createTask')).toMatchObject({
      input: { title: 'Хлеб' },
    });
    expect(keysOf(end, 'createTask')).toEqual(['draft-1']);
  });

  test('повтор submit с тем же requestId уходит с тем же ключом; без меты ключ — новый на каждый вызов', async () => {
    const { client, end } = await listed(answered());
    const meta = { requestId: 'draft-2' };

    await client.submit('main', 'create', { title: 'Хлеб' }, undefined, meta);
    await client.submit('main', 'create', { title: 'Хлеб' }, undefined, meta);
    await client.submit('main', 'create', { title: 'Сыр' });
    await client.submit('main', 'create', { title: 'Сыр' });

    const keys = keysOf(end, 'createTask');
    expect(keys.slice(0, 2)).toEqual(['draft-2', 'draft-2']);
    expect(keys[2]).not.toBe(keys[3]);
    expect(keys).not.toContain(undefined);
  });

  test('revision и мета вместе: ревизия вида по умолчанию текущая, ключ из меты', async () => {
    const { client, end } = await listed(answered());
    const revision = client.region('main').view?.revision ?? 0;

    const outcome = await client.submit(
      'main',
      'create',
      { title: 'Хлеб' },
      revision,
      { requestId: 'draft-3' },
    );

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(keysOf(end, 'createTask')).toEqual(['draft-3']);
  });

  test('confirm(region) повторяет ключ и версию правки, с которыми действие спросило подтверждение', async () => {
    const end = answered();
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    const asked = await client.submit(
      'main',
      'completeSelected',
      {},
      undefined,
      { requestId: 'draft-4', expectedVersion: 7 },
    );
    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(end.names()).not.toContain('completeTasks');

    const done = await client.confirm('main');

    expect(done).toMatchObject({ kind: 'stayed' });
    expect(keysOf(end, 'completeTasks')).toEqual(['draft-4']);
  });

  test('expectedVersion из меты доходит до шага кода экрана; без меты сверки нет', async () => {
    const { client, code } = await rewriting();

    await client.submit('main', 'rename', { title: 'Хлеб' }, undefined, {
      expectedVersion: 3,
    });
    await client.submit('main', 'rename', { title: 'Сыр' });

    expect(code.written).toEqual(['Хлеб', 'Сыр']);
    expect(code.versions).toEqual([3, undefined]);
  });

  test('confirm(region) исполняет с той же версией правки, что была в submit', async () => {
    const { client, code } = await rewriting();
    const asked = await client.submit(
      'main',
      'rewrite',
      { title: 'ок' },
      undefined,
      {
        expectedVersion: 5,
      },
    );
    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(code.versions).toEqual([]);

    await client.confirm('main');

    expect(code.written).toEqual(['ок']);
    expect(code.versions).toEqual([5]);
  });

  test('жест submitInput версию правки не несёт: confirm после жеста — без сверки', async () => {
    const { client, code } = await rewriting();
    const target = new DropTarget(client, 'main', 'rewrite', 'title');
    await target.drop('ок');

    await client.confirm('main');

    expect(code.versions).toEqual([undefined]);
  });

  test('local(region, name, input): вход как есть, замечание схемы — данными области', async () => {
    const { client, end } = await listed(answered());

    const changed = await client.local('main', 'toggle', { taskId: TASK_B });
    const rejected = await client.local('main', 'toggle', { taskId: 'Молоко' });

    expect(changed).toMatchObject({ kind: 'changed' });
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_B] });
    expect(rejected).toMatchObject({ kind: 'rejected' });
    expect(client.region('main').issues.length).toBeGreaterThan(0);
    expect(end.names()).toEqual(['listTasks']);
  });
});

describe('PageClient — отказы формы: поле и конфликт версий', () => {
  const TOO_MANY = ErrorDef.serialize(
    TaskErrors.TOO_MANY_OPEN.make({ limit: 3 }),
  );

  test('refused с refusal.field у отправки формы: заметки области нет — текст отказа ляжет у поля формы', async () => {
    const { client, end } = await rewriting();
    end.answer('createTask', err(TOO_MANY));

    const outcome = await client.submit(
      'main',
      'register',
      { title: 'Хлеб' },
      undefined,
      { requestId: 'form-1' },
    );

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: TaskErrors.TOO_MANY_OPEN.code, field: 'title' },
    });
    expect(client.region('main').note).toBeUndefined();
    expect(client.region('main').view?.status).toBe('ready');
  });

  test('refused с refusal.field у жеста: заметка области с текстом отказа — формы, куда его положить, нет', async () => {
    const { client, end } = await rewriting();
    end.answer('createTask', err(TOO_MANY));

    const outcome = await client.submitInput(
      'main',
      'register',
      { title: 'Хлеб' },
      client.region('main').view?.revision ?? 0,
    );

    if (outcome.kind !== 'refused') throw new Error('ожидался отказ');
    expect(outcome.refusal.field).toBe('title');
    expect(client.region('main').note).toBe(outcome.refusal.text);
  });

  test('refused без поля: заметка области с текстом отказа, как раньше', async () => {
    const { client, end } = await rewriting();
    end.answer('createTask', err(ErrorDef.serialize(denied)));

    const outcome = await client.submit('main', 'register', { title: 'Хлеб' });

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
  });

  test('VERSION_CONFLICT: данные перечитаны, заметка — FORM_TEXTS.conflict, вид готов', async () => {
    const end = answered().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.VERSION_CONFLICT.make({ aggregate: 'task', uuid: TASK_A }),
        ),
      ),
    );
    const { client } = await listed(end);
    const log = journal(client, 'main');

    const outcome = await client.submit('main', 'create', { title: 'Хлеб' });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.VERSION_CONFLICT.code },
    });
    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(2);
    expect(refreshPeriods(log)).toBe(1);
    expect(client.region('main').note).toBe(FORM_TEXTS.conflict);
    expect(client.region('main').view?.status).toBe('ready');
    expect(client.region('main').refreshing).toBe(false);
  });

  test('отказ без конфликта версий не перечитывает область: один listTasks', async () => {
    const end = answered().answer(
      'createTask',
      err(ErrorDef.serialize(denied)),
    );
    const { client } = await listed(end);

    await client.submit('main', 'create', { title: 'Хлеб' });

    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(1);
    expect(client.region('main').note).not.toBe(FORM_TEXTS.conflict);
  });

  test('REQUEST_CONFLICT с reason input: область перечитана, заметка — прошлая отправка могла записаться', async () => {
    const conflict = CoreErrors.REQUEST_CONFLICT.make({
      requestId: 'draft-5',
      reason: 'input',
    });
    const end = answered().answer(
      'createTask',
      err(ErrorDef.serialize(conflict)),
    );
    const { client } = await listed(end);
    const log = journal(client, 'main');

    const outcome = await client.submit('main', 'create', { title: 'Хлеб' });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.REQUEST_CONFLICT.code, reason: 'input' },
    });
    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(2);
    expect(refreshPeriods(log)).toBe(1);
    expect(client.region('main').note).toBe(
      about(CREATE, FORM_TEXTS.superseded),
    );
    // Прочиталось не по нажатию: слова прежние, «Проверить» остаётся.
    expect(client.region('main').check).toBe(true);
    expect(client.region('main').view?.status).toBe('ready');
  });

  test('REQUEST_CONFLICT с reason executed: заметка с текстом отказа, область не перечитывается', async () => {
    const conflict = CoreErrors.REQUEST_CONFLICT.make({
      requestId: 'draft-5',
      reason: 'executed',
    });
    const end = answered().answer(
      'createTask',
      err(ErrorDef.serialize(conflict)),
    );
    const { client } = await listed(end);

    const outcome = await client.submit('main', 'create', { title: 'Хлеб' });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.REQUEST_CONFLICT.code, reason: 'executed' },
    });
    expect(client.region('main').note).toBe(ErrorText.of(conflict).summary);
    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(1);
  });
});

describe('PageClient — состояние области остаётся данными JSON', () => {
  test('на каждом значении журнала трёх областей, в том числе с замечаниями: JSON-копия равна, значение не меняется после выдачи', async () => {
    const { client } = tab(answered(), undefined, CARD_IN_MODAL);
    const seen: { state: PageViewState; json: string }[] = [];
    for (const region of ['main', 'side', 'modal'] as const) {
      client.source(region).subscribe((state) => {
        seen.push({ state, json: JSON.stringify(state) });
      });
    }

    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    await client.openLink(ASSIGNED);
    await client.submit('main', 'create', { title: '' });
    await client.local('main', 'toggle', { taskId: 'нет' });
    await client.submit('modal', 'assign', { assigneeId: 'не-uuid' });
    await client.submit('main', 'create', { title: 'Хлеб' });

    expect(seen.some((s) => s.state.issues.length > 0)).toBe(true);
    for (const { state, json } of seen) {
      expect(JSON.parse(json)).toEqual(state);
      expect(JSON.stringify(state)).toBe(json);
    }
  });
});

describe('PageClient — отказ route, окно при уходе, resume без восстановления', () => {
  test('route: сломан код экранов main и side — отклонён первой причиной, причиной main', async () => {
    const { codes, broken } = breakable();
    broken.add('taskList');
    broken.add('taskCard');
    const { client } = tab(answered(), codes);

    await expect(client.route(SIDE_CARD_URL)).rejects.toThrow(
      'код taskList не загрузился',
    );
  });

  test('уход из окна: окно, переоткрытое за время ожидания назначения, не закрывается', async () => {
    const end = answered();
    const { client } = tab(end, undefined, [
      { screen: TaskCardScreenDef, region: 'modal' },
      { screen: AssignedTasksScreenDef, region: 'modal' },
    ]);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    end.hold('listTasks');

    const going = client.submit('modal', 'back', {});
    await end.flush();
    expect(client.region('main').status).toBe('loading');
    client.close('modal');
    await client.openLink(ASSIGNED);
    expect(client.region('modal').view?.screen).toBe(ASSIGNED_ID);
    end.release('listTasks');
    await going;

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('modal').view?.screen).toBe(ASSIGNED_ID);
  });

  describe('resume: адрес декодируется, но экземпляр не восстановлен', () => {
    /** Снимок трёх областей, у выбранных ревизия испорчена: адрес читается, `restore` отказывает. */
    const spoiled = async (regions: readonly PageRegionName[]) => {
      const snapshot = (await layered()).client.snapshot();
      const patched: Record<string, unknown> = { ...snapshot };
      for (const name of regions) {
        patched[name] = { ...snapshot[name], revision: 'x' };
      }
      return patched;
    };

    test('side и modal — обе пусты, не в loading; main восстановлена', async () => {
      const second = tab(answered());

      await second.client.resume(await spoiled(['side', 'modal']));

      expect(second.client.region('side')).toEqual(EMPTY_REGION);
      expect(second.client.region('modal')).toEqual(EMPTY_REGION);
      expect(second.client.region('main').view?.screen).toBe(LIST_ID);
    });

    test('main — вход start, не loading; прочие восстановлены', async () => {
      const second = tab(answered());

      await second.client.resume(await spoiled(['main']));

      expect(second.client.region('main').status).toBe('ready');
      expect(second.client.region('main').view?.address).toEqual(LIST);
      expect(second.client.region('side').view?.screen).toBe(ASSIGNED_ID);
      expect(second.client.region('modal').view?.screen).toBe(CARD_ID);
    });
  });
});

// История вкладки: порт `history` в сборке клиента. Шаг (новая запись) —
// смена экрана корневой области и открытие панели либо окна (запись с `over`;
// каждая новая запись — `depth` на единицу больше): исход `moved` и `exited`,
// ссылка уведомления, `route`. Закрытие панели или окна, если текущую запись
// положило их открытие, — движение назад по истории, новой записи нет; без
// `over` — замена. Листание, выбор, действия внутри слоя — замена. Запись —
// строка JSON `{"version":1,"regions":…}` со снимком областей и метками; URL —
// `url()`. «Назад» и «Вперёд» ставят области по URL и записи, перезагрузка —
// `boot()` тем же путём. Порт — подставная история: `back()`/`forward()`
// ждут клиента.

/** Запись истории как её пишет клиент. */
type HistoryRecordJson = {
  readonly version: number;
  readonly regions: Readonly<Record<string, PageSlotJson>>;
  readonly depth?: number;
  readonly over?: boolean;
};

const CARD_B = { screen: CARD_ID, params: { taskId: TASK_B } };
const CARD_C = { screen: CARD_ID, params: { taskId: TASK_C } };
const sideUrl = (path: string, query = '/') =>
  `${query}${query.includes('?') ? '&' : '?'}_side=${encodeURIComponent(path)}`;
const SIDE_B_URL = sideUrl(`/todo/taskCard?taskId=${TASK_B}`);
const ASSIGNED_IN_MODAL: readonly PagePlacement[] = [
  { screen: AssignedTasksScreenDef, region: 'modal' },
];

/** Разобранная запись истории `at` (по умолчанию — текущая). */
const recordAt = (
  history: MemoryPageHistory,
  at = history.position,
): HistoryRecordJson => {
  const record = history.entries()[at]?.record;
  if (typeof record !== 'string') {
    throw new Error(`запись ${at} не строка: ${String(record)}`);
  }
  return JSON.parse(record);
};

/** Области записи истории `at` по порядку имён. */
const regionsAt = (history: MemoryPageHistory, at = history.position) =>
  Object.keys(recordAt(history, at).regions).sort();

const urlsOf = (history: MemoryPageHistory) =>
  history.entries().map((entry) => entry.url);

/** Метки записи истории `at`: сколько своих записей позади и положена ли она открытием слоя. */
const marksAt = (history: MemoryPageHistory, at = history.position) =>
  PageHistoryRecord.marks(history.entries()[at]?.record);

/** Строка записи истории со слотами `regions`, как её пишет клиент. */
const recordOf = (regions: Readonly<Record<string, unknown>>) =>
  JSON.stringify({ version: 1, regions });

/** Вкладка с историей после первой загрузки по текущей записи. */
const booted = async (
  history = new MemoryPageHistory('/'),
  placements?: readonly PagePlacement[],
  end = answered(),
) => {
  const t = tab(end, undefined, placements, history);
  await t.client.boot();
  return { ...t, history };
};

/** Список с выбором A, затем страница поручений: корень сменился — две записи. */
const stepped = async () => {
  const t = await booted();
  await t.client.local('main', 'toggle', { taskId: TASK_A });
  await t.client.route('/assigned');
  return t;
};

/** Поручение с исполнителем: у «Поручения» появляется карточка исполнителя. */
const ASSIGNEE_ROW = {
  ...stateOf(TASK_A, 'Хлеб', 'open'),
  ownerId: testUuid(9),
  assignment: { assigneeId: SUBJECT_ID, assignedAt: AT },
};
const MENU_ID = 'exampleUi/todo/mainMenu';
const USER_CARD_ID = 'exampleUi/users/userCard';
const MENU_IN_MODAL: readonly PagePlacement[] = [
  { screen: MainMenuScreenDef, region: 'modal' },
];

/**
 * Вторая модуль-фикстура: два UI-модуля поверх учебного приложения. Список
 * людей (`roster`) с параметром страницы, состоянием фильтра и переходом в
 * карточку другого модуля (`cards`); у карточки нет ни выхода, ни «Назад».
 * Строка поиска в адресе — необязательный параметр: одиночный суррогат в ней
 * не выражается в URL.
 */
const ProfileScreenDef = ScreenDef.define({
  name: 'profile',
  label: 'Человек',
  description: 'Карточка человека: ни выхода, ни возврата.',
  params: v.strictObject({
    personId: v.pipe(v.string(), v.description('Человек')),
  }),
  reads: [],
  data: v.object({}),
});

const PeopleScreenDef = ScreenDef.define({
  name: 'people',
  label: 'Люди',
  description: 'Список людей по страницам с фильтром.',
  params: v.strictObject({
    page: v.pipe(
      v.number(),
      v.integer(),
      v.minValue(0),
      v.description('Страница списка'),
    ),
    query: v.optional(v.pipe(v.string(), v.description('Строка поиска'))),
  }),
  reads: [],
  data: v.object({}),
  state: v.strictObject({
    filter: v.pipe(v.string(), v.description('Фильтр списка')),
  }),
  actions: {
    open: {
      label: 'Открыть',
      description: 'Карточка человека.',
      input: v.object({
        personId: v.pipe(v.string(), v.description('Человек')),
      }),
      to: (): readonly AnyScreenDef[] => [ProfileScreenDef],
    },
    find: {
      label: 'Найти',
      description: 'Тот же список со строкой поиска.',
      input: v.object({
        query: v.pipe(v.string(), v.description('Строка поиска')),
      }),
    },
  },
  locals: {
    mark: {
      label: 'Отфильтровать',
      description: 'Фильтр списка без вызова на сервер.',
      input: v.object({
        filter: v.pipe(v.string(), v.description('Фильтр списка')),
      }),
    },
  },
});

class PeopleCode extends ScreenCode<typeof PeopleScreenDef> {
  override readonly locals = {
    mark: (_state: unknown, _data: unknown, input: { filter: string }) => ({
      filter: input.filter,
    }),
  };

  override readonly actions: Partial<ActionSteps<typeof PeopleScreenDef>> = {
    open: { done: ({ input }) => ProfileScreenDef.at(input) },
    find: {
      done: ({ params, input }) =>
        PeopleScreenDef.at({ page: params.page, query: input.query }),
    },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override initialState(): { filter: string } {
    return { filter: '' };
  }
}

class ProfileCode extends ScreenCode<typeof ProfileScreenDef> {
  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

const RosterUiModuleDef = UiModuleDef.define({
  name: 'roster',
  label: 'Люди',
  description: 'Список людей.',
  screens: [PeopleScreenDef],
  stories: [],
});

const CardsUiModuleDef = UiModuleDef.define({
  name: 'cards',
  label: 'Карточки',
  description: 'Карточка человека.',
  screens: [ProfileScreenDef],
  stories: [],
});

const RosterSetDef = UiSetDef.define({
  name: 'rosterUi',
  label: 'Набор людей',
  description: 'Два UI-модуля: список людей и карточки.',
  app: ExampleAppDef,
  modules: [RosterUiModuleDef, CardsUiModuleDef],
});

/** Вход на карточку вводит модуль `cards` в приложение (модули области). */
const RosterAppDef = UiAppDef.define({
  name: 'rosterPages',
  label: 'Люди на страницах',
  description: 'Приложение страниц двух UI-модулей.',
  set: RosterSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Люди',
      description: 'Список людей с начала.',
      address: PeopleScreenDef.at({ page: 0 }),
    },
    profile: {
      label: 'Человек',
      description: 'Карточка человека.',
      address: ProfileScreenDef.at({ personId: 'p-1' }),
    },
  },
});

const PEOPLE_ID = 'rosterUi/roster/people';
const PROFILE_ID = 'rosterUi/cards/profile';

/** Вкладка фикстуры с историей после первой загрузки; карточка — в `main`. */
const rostered = async (history: MemoryPageHistory, faults: UiFault[] = []) => {
  const client = new PageClient({
    app: RosterAppDef,
    codes: AppCodeLoaders.of(RosterAppDef, [
      CodeLoaders.of(RosterUiModuleDef, [
        CodeLoader.screen(PeopleScreenDef, async () => new PeopleCode()),
      ]),
      CodeLoaders.of(CardsUiModuleDef, [
        CodeLoader.screen(ProfileScreenDef, async () => new ProfileCode()),
      ]),
    ]),
    routes: [{ path: '/', entry: 'start' }],
    end: new StubEnd(),
    placements: [{ screen: ProfileScreenDef, region: 'main' }],
    observer: new MemoryUiObserver(),
    clock: new ManualPageClock(),
    history,
    faults: (fault) => faults.push(fault),
  });
  await client.boot();
  return client;
};

describe('PageClient — история: шаг и замена', () => {
  test('boot на / без записи — список в main; одна запись со слотом main после готовности; новых записей нет', async () => {
    const history = new MemoryPageHistory('/');
    const { client } = tab(answered(), undefined, undefined, history);

    await client.boot();

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(urlsOf(history)).toEqual(['/']);
    expect(recordAt(history)).toEqual({
      version: 1,
      regions: {
        main: { address: LIST, revision: 1, state: { selected: [] } },
      },
    });
    expect(history.pushes).toBe(0);
  });

  test('локальное действие — та же запись заменена новым состоянием; записей одна', async () => {
    const { client, history } = await booted();

    await client.local('main', 'toggle', { taskId: TASK_A });

    expect(urlsOf(history)).toEqual(['/']);
    expect(recordAt(history).regions.main?.state).toEqual({
      selected: [TASK_A],
    });
    expect(history.pushes).toBe(0);
  });

  test('листание — другие параметры того же экрана — замена: запись одна, URL новый, шага нет', async () => {
    const { client, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });

    await client.submit('main', 'next', {});

    expect(urlsOf(history)).toEqual(['/?page=1']);
    expect(history.pushes).toBe(0);
    expect(history.position).toBe(0);
    expect(recordAt(history).regions.main).toEqual({
      address: { screen: LIST_ID, params: { page: 1 } },
      revision: 1,
      state: { selected: [] },
    });
  });

  test('смена экрана корня — новая запись; у прежней — уходящее состояние; метки: depth 1, без over', async () => {
    const { history } = await stepped();

    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    expect(recordAt(history, 0).regions.main?.state).toEqual({
      selected: [TASK_A],
    });
    expect(recordAt(history, 1).regions.main?.address).toEqual(ASSIGNED);
    expect(history.position).toBe(1);
    expect(marksAt(history)).toEqual({ depth: 1, over: false });
  });

  test('карточка рядом — новая запись с _side; у прежней слота side нет', async () => {
    const { client, history } = await booted();

    await client.submit('main', 'open', { taskId: TASK_B });

    expect(urlsOf(history)).toEqual(['/', SIDE_B_URL]);
    expect(regionsAt(history, 0)).toEqual(['main']);
    expect(regionsAt(history, 1)).toEqual(['main', 'side']);
    expect(recordAt(history).regions.side?.address).toEqual(CARD_B);
  });

  test('открытие панели — запись с over и depth 1; прежняя — без меток слоя', async () => {
    const { client, history } = await booted();

    await client.submit('main', 'open', { taskId: TASK_B });

    expect(marksAt(history)).toEqual({ depth: 1, over: true });
    expect(marksAt(history, 0)).toEqual({ depth: 0, over: false });
  });

  test('close(side) при записи открытия — движение назад: записей не прибавилось, side пуста, main — тот же объект', async () => {
    const { client, end, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });
    const main = client.region('main');
    const pushes = history.pushes;

    client.close('side');
    await end.flush();

    expect(history.position).toBe(0);
    expect(history.pushes).toBe(pushes);
    expect(urlsOf(history)).toEqual(['/', SIDE_B_URL]);
    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(client.region('main')).toBe(main);
  });

  test('close(side) при записи без over (панель пришла по ссылке) — замена: назад не идём, URL без _side', async () => {
    const history = new MemoryPageHistory('/earlier');
    history.push(SIDE_B_URL, 'запись по ссылке');
    const { client, end } = await booted(history);
    expect(client.region('side').view?.address).toEqual(CARD_B);

    client.close('side');
    await end.flush();

    expect(history.position).toBe(1);
    expect(history.pushes).toBe(1);
    expect(urlsOf(history)).toEqual(['/earlier', '/']);
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('ссылка уведомления — новая запись', async () => {
    const { client, history } = await booted();

    await client.openLink(ASSIGNED);

    expect(urlsOf(history)).toEqual(['/', sideUrl('/assigned')]);
    expect(recordAt(history).regions.side?.address).toEqual(ASSIGNED);
  });

  test('выход из экрана в main при depth 0 — новая запись со входом start', async () => {
    const { client, history } = await booted(
      new MemoryPageHistory('/assigned'),
    );

    const outcome = await client.submit('main', 'close', {});

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(urlsOf(history)).toEqual(['/assigned', '/']);
    expect(recordAt(history).regions.main?.address).toEqual(LIST);
    expect(marksAt(history)).toEqual({ depth: 1, over: false });
  });

  test('уход из окна переходом на тот же адрес main — движение назад: записей не прибавилось, окно закрыто; в записи «Вперёд» окно цело', async () => {
    const { client, end, history } = await booted(undefined, CARD_IN_MODAL);
    await client.submit('main', 'open', { taskId: TASK_B });
    expect(urlsOf(history)).toEqual(['/', '/']);

    await client.submit('modal', 'back', {});
    await end.flush();

    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(urlsOf(history)).toEqual(['/', '/']);
    expect(history.position).toBe(0);
    expect(regionsAt(history, 0)).toEqual(['main']);
    expect(regionsAt(history, 1)).toEqual(['main', 'modal']);
  });

  test('переход из окна на другой экран корня заменяет запись открытия: новой записи нет, over снят', async () => {
    const end = answered()
      .answer('listAssignedTasks', ok([ASSIGNEE_ROW]))
      .answer('getUser', ok({ userId: testUuid(1), active: true }));
    const { client, history } = await booted(undefined, ASSIGNED_IN_MODAL, end);
    await client.openLink(ASSIGNED);
    const pushes = history.pushes;

    await client.submit('modal', 'openAssignee', {});
    await end.flush();

    expect(client.region('main').view?.screen).toBe(USER_CARD_ID);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(history.entries()).toHaveLength(2);
    expect(history.position).toBe(1);
    expect(history.pushes).toBe(pushes);
    expect(regionsAt(history)).toEqual(['main']);
    expect(marksAt(history)).toEqual({ depth: 1, over: false });
  });

  test('«Повторить» — записей не прибавилось', async () => {
    const { client, history } = await booted();

    await client.retry('main');

    expect(history.entries()).toHaveLength(1);
    expect(history.pushes).toBe(0);
  });

  test('сигнал перечитывания — ревизия растёт, запись не переписывается', async () => {
    const { client, end, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    const replaces = history.replaces;

    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));

    expect(client.region('main').view?.revision).toBe(2);
    expect(history.replaces).toBe(replaces);
    expect(history.entries()).toHaveLength(1);
  });

  test('исход stayed — записей не прибавилось', async () => {
    const { client, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });

    const outcome = await client.submit('side', 'assign', {
      assigneeId: testUuid(2),
    });

    expect(outcome.kind).toBe('stayed');
    expect(history.entries()).toHaveLength(2);
  });

  test('восстановление при attach — ни новых записей, ни замены', async () => {
    const { client, end, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    const replaces = history.replaces;
    const revision = client.region('main').view?.revision ?? 0;
    end.drop();

    await client.attach(nextEnd());

    expect(client.region('main').view?.revision).toBe(revision + 1);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(history.entries()).toHaveLength(1);
    expect(history.replaces).toBe(replaces);
  });

  test('листание: пока цель грузится, записи не пишутся; после готовности — одна замена с новым URL', async () => {
    const { client, end, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    end.hold('listTasks');
    const replaces = history.replaces;

    const going = client.submit('main', 'next', {});
    await end.flush();

    expect(client.region('main').status).toBe('loading');
    expect(history.pushes).toBe(0);
    expect(history.replaces).toBe(replaces);
    expect(recordAt(history).regions.main?.address).toEqual(LIST);
    end.release('listTasks');
    await going;
    expect(history.replaces).toBe(replaces + 1);
    expect(urlsOf(history)).toEqual(['/?page=1']);
    expect(regionsAt(history)).toEqual(['main']);
  });

  test('смена экрана корня: пока цель грузится, текущая запись — только та, что положил шаг; после готовности — одна замена', async () => {
    const { client, end, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    end.hold('listAssignedTasks');
    const replaces = history.replaces;

    const going = client.route('/assigned');
    await end.flush();

    expect(client.region('main').status).toBe('loading');
    expect(history.pushes).toBe(1);
    expect(history.replaces).toBe(replaces);
    expect(recordAt(history).regions).toEqual({});
    end.release('listAssignedTasks');
    await going;
    expect(history.replaces).toBe(replaces + 1);
    expect(regionsAt(history)).toEqual(['main']);
  });

  test('отвергнутая форма и ожидающее подтверждение в запись не попадают: в слоте только адрес, ревизия, состояние', async () => {
    const { client, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    await client.submit('main', 'create', { title: '' });
    expect(client.region('main').issues).not.toEqual([]);

    await client.openLink(ASSIGNED);

    const record = recordAt(history);
    expect(Object.keys(record).sort()).toEqual([
      'depth',
      'over',
      'regions',
      'version',
    ]);
    expect(Object.keys(record.regions.main ?? {}).sort()).toEqual([
      'address',
      'revision',
      'state',
    ]);
    for (const word of ['confirm', 'issues', 'note']) {
      expect(history.entries()[1]?.record).not.toContain(word);
    }
  });

  test('ссылка не строится (одиночный суррогат в адресе) — ни новой записи, ни замены; запись прежнего экрана цела', async () => {
    const history = new MemoryPageHistory('/?page=2');
    const faults: UiFault[] = [];
    const client = await rostered(history, faults);
    await client.local('main', 'mark', { filter: 'Ан' });
    const before = history.entries();
    const replaces = history.replaces;

    await client.submit('main', 'find', { query: '\uD800' });

    expect(client.region('main').view?.address.params).toEqual({
      page: 2,
      query: '\uD800',
    });
    expect(client.url()).toBeUndefined();
    expect(history.entries()).toEqual(before);
    expect(history.pushes).toBe(0);
    expect(history.replaces).toBe(replaces);
    expect(recordAt(history).regions.main?.state).toEqual({ filter: 'Ан' });
    expect(faults).toEqual([]);
  });

  test('без порта истории boot отклонён броском сборки', async () => {
    const { client } = tab(answered());

    await expect(client.boot()).rejects.toThrow(
      'PageClient: нет порта истории',
    );
  });
});

describe('PageClient — «Назад» и «Вперёд»', () => {
  test('«Назад» — прежний экран и состояние; «Вперёд» — следующий экран', async () => {
    const { client, history } = await stepped();

    await history.back();

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    await history.forward();
    expect(client.region('main').view?.address).toEqual(ASSIGNED);
    expect(history.entries()).toHaveLength(2);
  });

  test('«Назад» после перехода в экран другого UI-модуля — прежние параметры и состояние; у карточки нет ни выхода, ни «Назад»', async () => {
    const history = new MemoryPageHistory('/?page=2');
    const client = await rostered(history);
    await client.local('main', 'mark', { filter: 'Ан' });

    await client.submit('main', 'open', { personId: 'p-1' });

    expect(client.region('main').view?.screen).toBe(PROFILE_ID);
    expect(client.region('main').view?.actions).toEqual([]);
    expect(ProfileScreenDef.exits).toEqual({});
    expect(urlsOf(history)).toEqual([
      '/?page=2',
      '/cards/profile?personId=p-1',
    ]);
    await history.back();
    expect(client.region('main').view?.screen).toBe(PEOPLE_ID);
    expect(client.region('main').view?.address.params).toEqual({ page: 2 });
    expect(client.region('main').view?.state).toEqual({ filter: 'Ан' });
    await history.forward();
    expect(client.region('main').view?.address).toEqual({
      screen: PROFILE_ID,
      params: { personId: 'p-1' },
    });
  });

  test('«Назад» и «Вперёд» новых записей не кладут; текущая заменена итогом восстановления', async () => {
    const { history } = await stepped();
    const pushes = history.pushes;

    await history.back();
    await history.forward();

    expect(history.pushes).toBe(pushes);
    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    expect(recordAt(history, 0).regions.main?.state).toEqual({
      selected: [TASK_A],
    });
  });

  test('закрыть панель «Назадом» — side пуста, main — тот же объект, список заново не читался', async () => {
    const { client, end, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });
    const main = client.region('main');
    const calls = end.names().length;

    await history.back();

    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(client.region('main')).toBe(main);
    expect(end.names()).toHaveLength(calls);
  });

  test('открыть панель «Вперёдом» — карточка снова в side', async () => {
    const { client, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });
    await history.back();

    await history.forward();

    expect(client.region('side').view?.address).toEqual(CARD_B);
    expect(client.url()).toBe(SIDE_B_URL);
  });

  test('«Вперёд» после закрытия панели — карточка снова в side', async () => {
    const { client, end, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });
    client.close('side');
    await end.flush();

    await history.forward();

    expect(client.region('side').view?.address).toEqual(CARD_B);
    expect(client.url()).toBe(SIDE_B_URL);
  });

  test('окно в записи: «Вперёд» после закрытия — окно восстановлено; «Назад» — окно закрыто', async () => {
    const { client, end, history } = await booted(undefined, CARD_IN_MODAL);
    await client.submit('main', 'open', { taskId: TASK_B });
    client.close('modal');
    await end.flush();
    expect(urlsOf(history)).toEqual(['/', '/']);
    expect(client.region('modal')).toEqual(EMPTY_REGION);

    await history.forward();

    expect(client.region('modal').view?.address).toEqual(CARD_B);
    await history.back();
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });

  test('два «Назад» подряд без ожидания — итог второй записи; запись промежуточного шага сохранила свой слот main', async () => {
    const { client, history } = await stepped();
    await client.route('/');
    expect(urlsOf(history)).toEqual(['/', '/assigned', '/']);

    await Promise.all([history.back(), history.back()]);

    expect(history.position).toBe(0);
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(recordAt(history, 1).regions.main?.address).toEqual(ASSIGNED);
  });

  test('«Назад» без связи отложен: main в loading с пометкой, вызовов нет; после attach — экран с состоянием из записи', async () => {
    const { client, end, history } = await stepped();
    end.drop();

    const going = history.back();

    expect(await soon(going, end)).toBe('ждёт');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      address: LIST,
      stale: 'offline',
    });
    expect(end.afterBreak).toEqual([]);
    const next = nextEnd();
    await client.attach(next);
    expect(await soon(going, next)).toBe('разрешён');
    expect(client.region('main')).toMatchObject({ status: 'ready' });
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('конец сменился, пока грузится экран записи, — экран перечитан по новому концу: контекст нового hello, состояние из записи', async () => {
    const { history } = await stepped();
    const { codes, release } = holdable();
    const reloaded = history.reloaded();
    const { client } = tab(answered(), codes, undefined, reloaded);

    const going = reloaded.back();
    expect(client.region('main').status).toBe('loading');
    const next = nextEnd({ ...CONTEXT, readOnly: true });
    await client.attach(next);
    release();
    await going;
    await next.flush();

    expect(client.region('main').view?.context).toMatchObject({
      readOnly: true,
    });
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('main').stale).toBeUndefined();
  });

  test('ссылка внутри страницы — шаг: route даёт новую запись, «Назад» возвращает список', async () => {
    const { client, history } = await booted();

    await client.route('/assigned');

    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    await history.back();
    expect(client.region('main').view?.address).toEqual(LIST);
  });

  test('route с портом области вне ссылки не закрывает: side на месте', async () => {
    const { client, history } = await booted();
    await client.submit('main', 'open', { taskId: TASK_B });
    const side = client.region('side');

    await client.route('/assigned');

    expect(client.region('side')).toBe(side);
    expect(history.entries()).toHaveLength(3);
  });
});

describe('PageClient — перезагрузка', () => {
  /** Перезагрузка: те же записи истории, новая вкладка на новом конце, `boot()`. */
  const reload = async (
    history: MemoryPageHistory,
    placements?: readonly PagePlacement[],
  ) => booted(history.reloaded(), placements);

  test('три области восстановлены с состоянием; записей столько же, новых нет', async () => {
    const first = await booted(undefined, ASSIGNED_IN_MODAL);
    await first.client.local('main', 'toggle', { taskId: TASK_A });
    await first.client.submit('main', 'open', { taskId: TASK_B });
    await first.client.openLink(ASSIGNED);
    expect(first.client.region('modal').view?.screen).toBe(ASSIGNED_ID);

    const second = await reload(first.history, ASSIGNED_IN_MODAL);

    expect(second.client.region('main').view?.state).toEqual({
      selected: [TASK_A],
    });
    expect(second.client.region('side').view?.address).toEqual(CARD_B);
    expect(second.client.region('modal').view?.address).toEqual(ASSIGNED);
    expect(second.history.entries()).toHaveLength(3);
    expect(second.history.pushes).toBe(0);
  });

  test('перезагрузка на промежуточной записи после «Назад» — её области; «Вперёд» после перезагрузки — следующая запись', async () => {
    const first = await stepped();
    await first.client.openLink(CARD_C);
    await first.history.back();

    const second = await reload(first.history);

    expect(second.client.region('main').view?.address).toEqual(ASSIGNED);
    expect(second.client.region('side')).toEqual(EMPTY_REGION);
    await second.history.forward();
    expect(second.client.region('side').view?.address).toEqual(CARD_C);
  });

  test('перезагрузка на записи открытия панели: метки читаются из записи — закрытие панели идёт назад', async () => {
    const first = await booted();
    await first.client.submit('main', 'open', { taskId: TASK_B });

    const second = await reload(first.history);
    second.client.close('side');
    await second.end.flush();

    expect(second.history.position).toBe(0);
    expect(second.history.pushes).toBe(0);
    expect(urlsOf(second.history)).toEqual(['/', SIDE_B_URL]);
    expect(second.client.region('side')).toEqual(EMPTY_REGION);
  });

  test('испорченное состояние в записи — список по URL с начальным состоянием; запись заменена исправленной', async () => {
    const history = new MemoryPageHistory(
      '/',
      recordOf({
        main: { address: LIST, revision: 3, state: { selected: 42 } },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('main').view?.state).toEqual({ selected: [] });
    expect(recordAt(history).regions.main?.state).toEqual({ selected: [] });
  });

  test.each([
    [
      '-1',
      recordOf({
        main: { address: LIST, revision: -1, state: { selected: [TASK_A] } },
      }),
    ],
    [
      '1e309',
      `{"version":1,"regions":{"main":{"address":${JSON.stringify(LIST)},"revision":1e309,"state":{"selected":[${JSON.stringify(TASK_A)}]}}}}`,
    ],
  ])(
    'восстановление отказало (ревизия %s) — экран по адресу заново, начальное состояние',
    async (_, record) => {
      const history = new MemoryPageHistory('/', record);

      const { client } = await booted(history);

      expect(client.region('main').view?.address).toEqual(LIST);
      expect(client.region('main').view?.state).toEqual({ selected: [] });
      expect(client.region('main').view?.revision).toBe(1);
    },
  );

  describe('неразборчивая запись — экраны по URL с начальным состоянием, окно не восстановлено', () => {
    const regions = {
      main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
      side: { address: CARD_LINK, revision: 1 },
      modal: { address: ASSIGNED, revision: 1 },
    };

    test('запись другой версии', async () => {
      const record = JSON.stringify({ version: 2, regions });
      const history = new MemoryPageHistory(SIDE_CARD_URL, record);

      const { client } = await booted(history, ASSIGNED_IN_MODAL);

      expect(client.region('main').view?.address).toEqual(LIST);
      expect(client.region('main').view?.state).toEqual({ selected: [] });
      expect(client.region('side').view?.address).toEqual(CARD_LINK);
      expect(client.region('modal')).toEqual(EMPTY_REGION);
    });
  });

  test('годная запись при той же неразборчивой — окно восстановлено (контроль сцен неразборчивой записи)', async () => {
    const history = new MemoryPageHistory(
      SIDE_CARD_URL,
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
        modal: { address: ASSIGNED, revision: 1 },
      }),
    );

    const { client } = await booted(history, ASSIGNED_IN_MODAL);

    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('modal').view?.address).toEqual(ASSIGNED);
  });

  test('неразборчивый URL при годной записи — вход start с заметкой «Страница не найдена», side и окно пусты', async () => {
    const history = new MemoryPageHistory(
      '/нет',
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
        side: { address: CARD_LINK, revision: 1 },
        modal: { address: ASSIGNED, revision: 1 },
      }),
    );

    const { client } = await booted(history, ASSIGNED_IN_MODAL);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: LIST,
      note: PAGE_NOTES.notFound,
    });
    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(client.region('modal')).toEqual(EMPTY_REGION);
  });

  test('URL главнее записи: слот main с другим адресом — открыт адрес URL с начальным состоянием', async () => {
    const history = new MemoryPageHistory(
      '/?page=1',
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('main').view?.address.params).toEqual({ page: 1 });
    expect(client.region('main').view?.state).toEqual({ selected: [] });
  });

  test('_side в URL неразборчив — side пуста с заметкой, слот side записи не берётся; main открыт', async () => {
    const history = new MemoryPageHistory(
      `/?_side=${encodeURIComponent('/нет/такого')}`,
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
        side: { address: CARD_LINK, revision: 1 },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('side')).toEqual({
      ...EMPTY_REGION,
      note: PAGE_NOTES.notFound,
    });
  });

  test('URL главнее записи и для панели: _side с другой карточкой — карточка из URL', async () => {
    const history = new MemoryPageHistory(
      SIDE_B_URL,
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [] } },
        side: { address: CARD_LINK, revision: 1 },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('side').view?.address).toEqual(CARD_B);
  });

  test('панель вне ссылки — из записи: URL без _side, слот side в записи', async () => {
    const history = new MemoryPageHistory(
      '/',
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [] } },
        side: { address: CARD_LINK, revision: 1 },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('side').view?.address).toEqual(CARD_LINK);
  });

  test('чужой экран в слоте окна — окно пусто, остальные области целы', async () => {
    const history = new MemoryPageHistory(
      SIDE_CARD_URL,
      recordOf({
        main: { address: LIST, revision: 1, state: { selected: [TASK_A] } },
        side: { address: CARD_LINK, revision: 1 },
        modal: { address: { screen: 'нет/такого', params: {} }, revision: 1 },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('modal')).toEqual(EMPTY_REGION);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('side').view?.address).toEqual(CARD_LINK);
  });

  test('перезагрузка без связи — области в loading с пометкой, вызовов нет; после attach — восстановлены', async () => {
    const first = await booted();
    await first.client.local('main', 'toggle', { taskId: TASK_A });
    await first.client.submit('main', 'open', { taskId: TASK_B });
    const end = answered();
    const { client } = tab(end, undefined, undefined, first.history.reloaded());
    end.drop();

    const booting = client.boot();

    expect(await soon(booting, end)).toBe('ждёт');
    for (const name of ['main', 'side'] as const) {
      expect(client.region(name)).toMatchObject({
        status: 'loading',
        stale: 'offline',
      });
    }
    expect(end.afterBreak).toEqual([]);
    const next = nextEnd();
    await client.attach(next);
    expect(await soon(booting, next)).toBe('разрешён');
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('side').view?.address).toEqual(CARD_B);
  });
});

// Выход экрана при порте истории: цель решает ядро по исходам сторис приложения
// (`ExitTargets`), клиент её исполняет. `back` — в корне при `depth > 0` и
// записи без `over` движение назад по истории (запись предыдущего места
// восстанавливается с перечитыванием), иначе вход `start`; в панели и окне —
// закрытие слоя (движением назад, если запись положило его открытие). `home` —
// вход `start`, `at` — адрес исхода; для слоя они закрывают его, а цель
// открывается в корне.

describe('PageClient — выход сторис и цель', () => {
  test('корень, цель back, depth > 0 — возврат назад: список с выбором из записи, перечитан; записей не прибавилось', async () => {
    const { client, end, history } = await stepped();
    const lists = end.names().filter((name) => name === 'listTasks').length;

    const outcome = await client.submit('main', 'close', {});
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(history.position).toBe(0);
    expect(history.pushes).toBe(1);
    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(
      lists + 1,
    );
  });

  test('корень, цель back, запись открытия слоя — возврата назад нет: вход start', async () => {
    const { client, end, history } = await stepped();
    await client.openLink(CARD_LINK);
    const pushes = history.pushes;

    await client.submit('main', 'close', {});
    await end.flush();

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(history.pushes).toBe(pushes + 1);
    expect(history.position).toBe(pushes + 1);
  });

  test('корень, цель home, depth > 0 — вход start, а не возврат назад', async () => {
    const { client, end, history } = await booted(
      new MemoryPageHistory('/assigned'),
    );
    await client.route('/menu');
    expect(client.region('main').view?.screen).toBe(MENU_ID);

    const outcome = await client.submit('main', 'close', {});
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(urlsOf(history)).toEqual(['/assigned', '/menu', '/']);
    expect(history.position).toBe(2);
    expect(client.region('main').view?.address).toEqual(LIST);
  });

  test('корень, цель — адрес, depth 0: создание задачи открывает список с первой страницы', async () => {
    const { client, end, history } = await booted(
      new MemoryPageHistory('/?page=1'),
    );

    const outcome = await client.submit('main', 'create', { title: 'Сыр' });
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(urlsOf(history)).toEqual(['/']);
    expect(history.pushes).toBe(0);
  });

  test('корень, цель — адрес, depth > 0: назад не идём, адрес открыт на месте текущей записи', async () => {
    const { client, end, history } = await booted(
      new MemoryPageHistory('/assigned'),
    );
    await client.route('/?page=1');

    await client.submit('main', 'create', { title: 'Сыр' });
    await end.flush();

    expect(client.region('main').view?.address).toEqual(LIST);
    expect(urlsOf(history)).toEqual(['/assigned', '/']);
    expect(history.position).toBe(1);
    expect(history.pushes).toBe(1);
  });

  test('окно, цель home — окно закрыто, вход start открыт в корне; запись открытия заменена', async () => {
    const { client, end, history } = await booted(
      new MemoryPageHistory('/assigned'),
      MENU_IN_MODAL,
    );
    await client.openLink({ screen: MENU_ID, params: {} });
    expect(client.region('modal').view?.screen).toBe(MENU_ID);
    const pushes = history.pushes;

    const outcome = await client.submit('modal', 'close', {});
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(client.region('modal').status).toBe('empty');
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(history.pushes).toBe(pushes);
    expect(urlsOf(history)).toEqual(['/assigned', '/']);
    expect(marksAt(history)).toEqual({ depth: 1, over: false });
  });

  test('окно, цель — адрес: адрес открыт в корне, окно закрыто; запись открытия заменена без over', async () => {
    const { client, end, history } = await booted(
      new MemoryPageHistory('/assigned'),
      [{ screen: TaskListScreenDef, region: 'modal' }],
    );
    await client.openLink(LIST);
    expect(client.region('modal').view?.address).toEqual(LIST);
    const pushes = history.pushes;

    const outcome = await client.submit('modal', 'create', { title: 'Сыр' });
    await end.flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(client.region('modal').status).toBe('empty');
    expect(client.region('main').view?.address).toEqual(LIST);
    expect(history.pushes).toBe(pushes);
    expect(urlsOf(history)).toEqual(['/assigned', '/']);
    expect(marksAt(history)).toEqual({ depth: 1, over: false });
  });

  test('окно, цель home при корне уже на start: корень не открыт заново, окно закрыто движением назад', async () => {
    const { client, history } = await booted(undefined, MENU_IN_MODAL);
    await client.openLink({ screen: MENU_ID, params: {} });
    const main = client.region('main');

    await client.submit('modal', 'close', {});
    await history.settled();

    expect(client.region('modal').status).toBe('empty');
    expect(client.region('main')).toBe(main);
    expect(history.position).toBe(0);
    expect(history.pushes).toBe(1);
  });
});

describe('PageClient — сбой истории', () => {
  test('порт отказывает — переходы работают, в faults — узел канала и фиксированный текст без URL и без броска порта', async () => {
    const { client, faults, history } = await booted();
    const refusal = new Error('SecurityError: https://school.example/?page=1');
    history.fail(refusal);

    await client.submit('main', 'next', {});

    expect(client.region('main').view?.address.params).toEqual({ page: 1 });
    expect(history.entries()).toHaveLength(1);
    expect(faults.length).toBeGreaterThan(0);
    for (const fault of faults) {
      expect(fault.node).toBe(PAGE_CHANNEL);
      expect(fault.error).not.toBe(refusal);
      expect(fault.error).toEqual(new Error(PAGE_FAULTS.history));
    }
    expect(PAGE_FAULTS.history).toBe('запись истории не принята браузером');
  });

  test('после снятия отказа следующий шаг записан', async () => {
    const { client, history } = await booted();
    history.fail(new Error('SecurityError'));
    await client.submit('main', 'next', {});

    history.fail(undefined);
    await client.openLink(CARD_LINK);

    expect(history.entries()).toHaveLength(2);
    expect(history.current().url).toBe(
      sideUrl(`/todo/taskCard?taskId=${TASK_A}`, '/?page=1'),
    );
  });
});

describe('PageClient — переход по записи и идущие шаги', () => {
  test('«Назад» во время шага на тот же адрес, ещё грузящегося, — новой записи нет, «Вперёд» цел', async () => {
    const { client, end, history } = await stepped();
    const pushes = history.pushes;
    end.hold('listAssignedTasks');

    const going = client.route('/assigned');
    await end.flush();
    const back = history.back();
    await end.flush();
    end.release('listAssignedTasks');
    await Promise.all([going, back]);

    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    expect(history.position).toBe(0);
    expect(history.pushes).toBe(pushes);
  });

  test('«Назад» во время ухода из окна на тот же адрес — новой записи нет, слот окна в записи «Вперёд» цел', async () => {
    const { client, end, history } = await booted(undefined, CARD_IN_MODAL);
    await client.submit('main', 'open', { taskId: TASK_B });
    const pushes = history.pushes;
    end.hold('listTasks');

    const leaving = client.submit('modal', 'back', {});
    await end.flush();
    const back = history.back();
    await end.flush();
    end.release('listTasks');
    await Promise.all([leaving, back]);

    expect(history.position).toBe(0);
    expect(history.pushes).toBe(pushes);
    expect(recordAt(history, 1).regions.modal?.address).toEqual(CARD_B);
  });

  test('«Вперёд» к записи с окном, пока окно грузится, — промежуточный снимок (окна ещё нет) в запись не пишется', async () => {
    const end = answered();
    const { client, history } = await booted(undefined, ASSIGNED_IN_MODAL, end);
    await client.submit('main', 'open', { taskId: TASK_B });
    await client.openLink(ASSIGNED);
    expect(regionsAt(history, 2)).toEqual(['main', 'modal', 'side']);
    await Promise.all([history.back(), history.back()]);
    end.hold('listAssignedTasks');

    const going = Promise.all([history.forward(), history.forward()]);
    await end.flush();

    expect(history.position).toBe(2);
    expect(regionsAt(history, 2)).toEqual(['main', 'modal', 'side']);
    end.release('listAssignedTasks');
    await going;
    expect(client.region('side').view?.address).toEqual(CARD_B);
    expect(client.region('modal').view?.address).toEqual(ASSIGNED);
    expect(regionsAt(history, 2)).toEqual(['main', 'modal', 'side']);
  });

  test('отказ перехода по записи — в faults как есть; промис «Назад» разрешён, у main заметка', async () => {
    const { codes, broken } = breakable();
    const history = new MemoryPageHistory('/');
    const t = tab(answered(), codes, undefined, history);
    await t.client.boot();
    await t.client.route('/assigned');
    broken.add('taskList');

    await history.back();

    expect(t.faults).toHaveLength(1);
    expect(t.faults[0]?.node).toBe(PAGE_CHANNEL);
    expect(t.faults[0]?.error).toEqual(new Error('код taskList не загрузился'));
    expect(t.client.region('main').note).toBe(PAGE_NOTES.failed);
  });

  test('шаг сразу после начала первой загрузки — своя запись', async () => {
    const end = answered().hold('listTasks');
    const history = new MemoryPageHistory('/');
    const { client } = tab(end, undefined, undefined, history);

    const booting = client.boot();
    const going = client.route('/assigned');
    end.release('listTasks');
    await Promise.all([booting, going]);

    expect(urlsOf(history)).toEqual(['/', '/assigned']);
  });

  test('route на тот же адрес — новой записи нет', async () => {
    const { client, history } = await booted();

    await client.route('/');

    expect(urlsOf(history)).toEqual(['/']);
    expect(history.pushes).toBe(0);
  });

  test('route на тот же адрес во время первой загрузки — новой записи нет', async () => {
    const end = answered().hold('listTasks');
    const history = new MemoryPageHistory('/');
    const { client } = tab(end, undefined, undefined, history);

    const booting = client.boot();
    const going = client.route('/');
    end.release('listTasks');
    await Promise.all([booting, going]);

    expect(urlsOf(history)).toEqual(['/']);
    expect(history.pushes).toBe(0);
  });

  test('неразборчивый URL записи закрывает прочие области: панель пуста, у main заметка', async () => {
    const { client, history } = await booted(new MemoryPageHistory(SIDE_B_URL));
    expect(client.region('side').view?.address).toEqual(CARD_B);
    history.push('/нет', 'чужая');

    await history.back();
    await history.forward();

    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(client.region('main').note).toBe(PAGE_NOTES.notFound);
  });

  test('после перехода по записи отсев сброшен: чужая запись с тем же состоянием переписана', async () => {
    const { client, end, history } = await booted();
    await client.local('main', 'toggle', { taskId: TASK_A });
    history.push('/', 'чужая');

    await history.back();
    await history.forward();
    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));

    expect(recordAt(history, 1).regions.main?.state).toEqual({
      selected: [TASK_A],
    });
  });

  test('адрес слота с другим порядком ключей — тот же адрес: состояние из записи', async () => {
    const history = new MemoryPageHistory(
      '/',
      recordOf({
        main: {
          address: { params: { page: 0 }, screen: LIST_ID },
          revision: 1,
          state: { selected: [TASK_A] },
        },
      }),
    );

    const { client } = await booted(history);

    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
  });

  test('пустая область без цели в записи очищается: заметка прежней записи снята', async () => {
    const { client, history } = await booted(
      new MemoryPageHistory(`/?_side=${encodeURIComponent('/нет/такого')}`),
    );
    expect(client.region('side').note).toBe(PAGE_NOTES.notFound);

    await client.route('/assigned');
    await history.back();

    expect(client.region('side')).toEqual(EMPTY_REGION);
  });
});

/**
 * Код экранов, где одна следующая загрузка экрана `name` после `hold()` ждёт
 * `release()`; прочие загрузки — сразу.
 */
const heldOnce = (name: string) => {
  const codes = exampleCodes({}, ExamplePagesUiAppDef);
  const screen = codes.screen.bind(codes);
  let gate: PromiseWithResolvers<void> | undefined;
  codes.screen = async (def) => {
    const held = def.name === name ? gate : undefined;
    if (held !== undefined) {
      gate = undefined;
      await held.promise;
    }
    return screen(def);
  };
  return {
    codes,
    hold: () => {
      gate = Promise.withResolvers<void>();
      return gate;
    },
  };
};

describe('PageClient — переход по записи вытеснен действием', () => {
  test('«Назад» с удержанной загрузкой кода, затем route и локальное действие — запись шага и замены пишутся; поздняя загрузка записей не трогает', async () => {
    const { codes, hold } = heldOnce('assignedTasks');
    const history = new MemoryPageHistory('/assigned');
    const { client, end } = tab(answered(), codes, undefined, history);
    await client.boot();
    await client.route('/');
    const gate = hold();

    const back = history.back();
    await end.flush();
    expect(client.region('main').status).toBe('loading');
    await client.route('/');
    await client.local('main', 'toggle', { taskId: TASK_A });

    expect(urlsOf(history)).toEqual(['/assigned', '/']);
    expect(history.position).toBe(1);
    expect(recordAt(history).regions.main?.state).toEqual({
      selected: [TASK_A],
    });
    const written = history.entries();
    const pushes = history.pushes;
    gate.resolve();
    await back;
    await end.flush();
    expect(history.entries()).toEqual(written);
    expect(history.pushes).toBe(pushes);
    expect(client.region('main').view?.address).toEqual(LIST);
  });

  test('отказ первой загрузки — вызывающему: boot отклонён, main пуста с заметкой, faults пусты', async () => {
    const { codes, broken } = breakable();
    broken.add('taskList');
    const history = new MemoryPageHistory('/');
    const t = tab(answered(), codes, undefined, history);

    await expect(t.client.boot()).rejects.toThrow('код taskList не загрузился');

    expect(t.client.region('main')).toEqual({
      ...EMPTY_REGION,
      note: PAGE_NOTES.failed,
      failed: true,
    });
    expect(t.faults).toEqual([]);
  });
});

// Ожидаемый итог действия: жест передаёт вместе с входом функцию — данные
// вида, какими их покажет ответ. Область показывает итог до ответа
// (`expected: true`, «Ждём ответа…» в тексте) и откатывается к виду области,
// как только ответ пришёл или область перестала быть готовой той же ревизии
// того же экземпляра. Пока итог показан, действия этой области недоступны;
// соседняя область не ждёт. История, снимок и URL итога не видят.

const EXPECTING = 'Ждём ответа…';

/** Данные экрана со строками задач: прочие ключи, в том числе поля state строки, остаются как есть. */
const TasksData = v.looseObject({
  tasks: v.array(
    v.looseObject({ uuid: v.string(), title: v.string(), status: v.string() }),
  ),
});

/** Строка задачи карточки — state задачи: итог не теряет его поля. */
const CardData = v.looseObject({
  uuid: v.string(),
  title: v.string(),
  status: v.string(),
});

/** Итог «Выполнить» карточки: задача выполнена. */
const completed = (view: InstanceView) => ({
  ...v.parse(CardData, view.data),
  status: 'done',
});

/** Итог для экрана со строками задач: задача `taskId` выполнена, прочие как были. */
const finished = (taskId: string) => (view: InstanceView) => {
  const data = v.parse(TasksData, view.data);
  return {
    ...data,
    tasks: data.tasks.map((task) =>
      task.uuid === taskId ? { ...task, status: 'done' } : task,
    ),
  };
};

/** Вход вызова UC, как его видит заглушка. */
const CallInput = v.object({
  input: v.object({ taskId: v.string() }),
});

/**
 * Конец со списком задач, который помнит выполненные: `completeTask` с ответом
 * `result` (успех отмечает задачу) — по `release`. Остальные ответы — как у
 * `answered`.
 */
const completing = (result: SerializedResult = ok({})) => {
  const doneIds = new Set<string>();
  return answered()
    .answer('listTasks', () =>
      ok(
        TASKS.map((task) =>
          doneIds.has(task.uuid) ? { ...task, status: 'done' } : task,
        ),
      ),
    )
    .answer('completeTask', (call) => {
      if (result.ok) doneIds.add(v.parse(CallInput, call).input.taskId);
      return result;
    })
    .hold('completeTask');
};

/** Список в `main` и карточка Хлеба в `side`. */
const carded = async (end: StubEnd = completing()) => {
  const t = await listed(end);
  await t.client.submit('main', 'open', { taskId: TASK_A });
  return { ...t, rev: t.client.region('side').view?.revision ?? 0 };
};

const statusOf = (state: PageViewState): unknown =>
  v.parse(CardData, state.view?.data).status;

describe('PageClient — ожидаемый итог действия', () => {
  test('показ до ответа: сразу после жеста — итог и expected; текст области — «Ждём ответа…» и статус итога', async () => {
    const { client, end, text, rev } = await carded();

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(client.region('side').expected).toBe(true);
    expect(statusOf(client.region('side'))).toBe('done');
    expect(text.region('side')).toContain(EXPECTING);
    expect(text.region('side')).toContain('Статус: выполнена');
    await end.flush();
    expect(end.names()).toContain('completeTask');
    expect(client.region('side').expected).toBe(true);
    end.release('completeTask');
    await acting;
  });

  test('успех: stayed; журнал — «открыта», итог с expected, данные сервера новой ревизии без expected; «открыта» между ними нет', async () => {
    const { client, end, rev } = await carded();
    const log = journal(client, 'side');

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    end.release('completeTask');
    const outcome = await acting;

    expect(outcome).toEqual({ kind: 'stayed', revision: rev + 1 });
    const seen = log.map((state) => [
      state.view?.revision,
      statusOf(state),
      state.expected,
    ]);
    expect(seen[0]).toEqual([rev, 'open', undefined]);
    expect(seen[1]).toEqual([rev, 'done', true]);
    expect(seen.length).toBeGreaterThan(2);
    for (const entry of seen.slice(2)) {
      expect(entry).toEqual([rev + 1, 'done', undefined]);
    }
    expect(client.region('side').expected).toBeUndefined();
    expect(client.region('side').view?.data).toMatchObject({ status: 'done' });
  });

  test('отказ UC: refused; вид — «открыта» без expected, заметка — текст отказа; итог и заметка отказа вместе не показаны', async () => {
    const { client, end, rev } = await carded(
      completing(err(ErrorDef.serialize(denied))),
    );
    const log = journal(client, 'side');

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    end.release('completeTask');
    const outcome = await acting;

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
    expect(client.region('side').note).toBe(ErrorText.of(denied).summary);
    expect(log.some((state) => state.expected === true)).toBe(true);
    expect(
      log.some(
        (state) =>
          state.expected === true &&
          state.note === ErrorText.of(denied).summary,
      ),
    ).toBe(false);
  });

  test('ревизия устарела к жесту: перечитано сигналом до жеста — stale, итог ни разу не показан, вызова нет', async () => {
    const { client, end, rev } = await carded();
    end.emit(signalOf(watchOf(end, CARD_ID), 'e-1'));
    await end.flush();
    expect(client.region('side').view?.revision).toBe(rev + 1);
    const log = journal(client, 'side');

    const outcome = await client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(log.some((state) => state.expected === true)).toBe(false);
    expect(end.names()).not.toContain('completeTask');
  });

  test('перечитывание раньше в очереди: refreshing без итога; прочитано то же — итог показан, действие уходит', async () => {
    const { client, end, rev } = await carded();
    end.hold('listTasks');
    end.emit(signalOf(watchOf(end, CARD_ID), 'e-1'));

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(client.region('side').refreshing).toBe(true);
    expect(client.region('side').expected).toBeUndefined();
    await end.flush();
    expect(end.names()).not.toContain('completeTask');
    end.release('listTasks');
    await end.flush();

    expect(client.region('side').expected).toBe(true);
    end.release('completeTask');

    expect(await acting).toMatchObject({ kind: 'stayed' });
    expect(client.region('side').expected).toBeUndefined();
  });

  test('сигнал во время ожидания: итог и refreshing вместе; после ответа — ревизия выросла, expected нет', async () => {
    const { client, end, rev } = await carded();
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();

    end.emit(signalOf(watchOf(end, CARD_ID), 'e-1'));

    expect(client.region('side')).toMatchObject({
      expected: true,
      refreshing: true,
    });
    end.release('completeTask');
    await acting;
    await end.flush();
    expect(client.region('side').expected).toBeUndefined();
    expect(client.region('side').refreshing).toBe(false);
    expect(client.region('side').view?.revision).toBeGreaterThan(rev);
    expect(client.region('side').view?.data).toMatchObject({ status: 'done' });
  });

  test('отвергнутый вход: rejected, замечания есть, expected нет', async () => {
    const { client, rev } = await carded();

    const acting = client.submitInput(
      'side',
      'assign',
      { assigneeId: 'не-uuid' },
      rev,
      completed,
    );
    expect(client.region('side').expected).toBe(true);
    const outcome = await acting;

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(client.region('side').issues.length).toBeGreaterThan(0);
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
  });

  test('обрыв во время ожидания: сразу — нет связи без итога; исход refused с заметкой обрыва; после переподключения перечитано без итога', async () => {
    const { client, end, rev } = await carded();
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    expect(client.region('side').expected).toBe(true);

    end.drop();

    expect(client.region('side').stale).toBe('offline');
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
    const outcome = await acting;
    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(client.region('side').note).toBe(
      about('Выполнить', PAGE_NOTES.interruptedAct),
    );
    expect(client.region('side').expected).toBeUndefined();
    const next = nextEnd();
    await client.attach(next);
    expect(next.names()).toContain('listTasks');
    expect(client.region('side').stale).toBeUndefined();
    expect(client.region('side').expected).toBeUndefined();
    expect(client.region('side').status).toBe('ready');
  });

  test('без связи: unavailable disabled, итог не показан, на провод ничего', async () => {
    const { client, end, rev } = await carded();
    end.drop();
    const log = journal(client, 'side');

    const outcome = await client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'disabled' });
    expect(log.some((state) => state.expected === true)).toBe(false);
    expect(end.afterBreak).toEqual([]);
  });

  test('уход из области: moved — после исхода в main итога нет, карточка открыта', async () => {
    const { client } = await listed(completing());
    const rev = client.region('main').view?.revision ?? 0;

    const acting = client.submitInput(
      'main',
      'open',
      { taskId: TASK_B },
      rev,
      finished(TASK_B),
    );
    expect(client.region('main').expected).toBe(true);
    const outcome = await acting;

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(client.region('main').expected).toBeUndefined();
    expect(client.region('main').view?.data).toMatchObject({
      tasks: [{ status: 'open' }, { status: 'open' }],
    });
    expect(client.region('side').view?.address).toEqual(CARD_B);
  });

  test('закрытие во время ожидания: side пуста; после ответа — пуста, исход — вызывающему', async () => {
    const { client, end, rev } = await carded();
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    expect(client.region('side').expected).toBe(true);

    client.close('side');

    expect(client.region('side')).toEqual(EMPTY_REGION);
    end.release('completeTask');
    const outcome = await acting;
    expect(outcome.kind).toEqual(expect.any(String));
    expect(client.region('side')).toEqual(EMPTY_REGION);
  });

  test('тот же адрес заново во время ожидания: новый экземпляр той же ревизии — итога нет ни до, ни после ответа', async () => {
    const { client, end, rev } = await carded();
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    expect(client.region('side').expected).toBe(true);

    await client.openLink(CARD_LINK);

    expect(client.region('side').view?.address).toEqual(CARD_LINK);
    expect(client.region('side').view?.revision).toBe(rev);
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
    end.release('completeTask');
    await acting;
    await end.flush();
    expect(client.region('side').expected).toBeUndefined();
  });

  test('«Назад» во время ожидания: панель закрыта, «Вперёд» вернул карточку — итога нет', async () => {
    const end = completing();
    const { client, history } = await booted(undefined, undefined, end);
    await client.submit('main', 'open', { taskId: TASK_A });
    const rev = client.region('side').view?.revision ?? 0;
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();
    expect(client.region('side').expected).toBe(true);

    await history.back();

    expect(client.region('side').status).toBe('empty');
    await history.forward();
    expect(client.region('side').view?.address).toEqual(CARD_LINK);
    expect(client.region('side').expected).toBeUndefined();
    end.release('completeTask');
    await acting;
    await end.flush();
    expect(client.region('side').expected).toBeUndefined();
  });

  test('история: от постановки до снятия итога записей и замен нет; запись и ссылка — без итога', async () => {
    const end = completing();
    const { client, history } = await booted(undefined, undefined, end);
    await client.submit('main', 'open', { taskId: TASK_A });
    const rev = client.region('side').view?.revision ?? 0;
    const { pushes, replaces } = history;
    const url = client.url();

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(client.region('side').expected).toBe(true);
    expect([history.pushes, history.replaces]).toEqual([pushes, replaces]);
    await end.flush();
    expect(client.region('side').expected).toBe(true);
    expect([history.pushes, history.replaces]).toEqual([pushes, replaces]);
    expect(client.url()).toBe(url);
    expect(JSON.stringify(history.entries())).not.toContain('expected');
    expect(JSON.stringify(client.snapshot())).not.toContain('expected');
    end.release('completeTask');
    await acting;
    expect(history.pushes).toBe(pushes);
    expect(client.url()).toBe(url);
    expect(JSON.stringify(history.entries())).not.toContain('expected');
  });

  test('история после отказанной замены: итог до ответа записей и замен не даёт', async () => {
    const end = completing();
    const { client, history } = await booted(undefined, undefined, end);
    await client.submit('main', 'open', { taskId: TASK_A });
    history.fail(new Error('замена отказана'));
    await client.local('main', 'toggle', { taskId: TASK_A });
    history.fail(undefined);
    const { pushes, replaces } = history;
    const rev = client.region('side').view?.revision ?? 0;

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );

    expect(client.region('side').expected).toBe(true);
    expect([history.pushes, history.replaces]).toEqual([pushes, replaces]);
    end.release('completeTask');
    await acting;
  });

  test('жест с итогом по виду в отказе: итога нет, сбоев нет', async () => {
    const end = completing().answer(
      'listTasks',
      err(ErrorDef.serialize(denied)),
    );
    const { client, faults } = await listed(end);
    expect(client.region('main').status).toBe('refused');
    const rev = client.region('main').view?.revision ?? 0;

    const acting = client.submitInput(
      'main',
      'completeSelected',
      {},
      rev,
      finished(TASK_A),
    );

    expect(client.region('main').expected).toBeUndefined();
    expect(faults).toEqual([]);
    await acting;
  });

  test('подтверждение: жест с итогом — confirm без итога; «Да» с итогом — итог вместе с прежним подтверждением; после ответа снят', async () => {
    const end = completing().hold('completeTasks');
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    const rev = client.region('main').view?.revision ?? 0;
    const all = finished(TASK_A);

    const asked = await client.submitInput(
      'main',
      'completeSelected',
      {},
      rev,
      all,
    );

    expect(asked).toMatchObject({ kind: 'confirm' });
    expect(client.region('main').expected).toBeUndefined();
    const confirm = client.region('main').confirm;
    expect(confirm).toMatchObject({ action: 'completeSelected' });

    const confirming = client.confirm('main', all);

    expect(client.region('main').expected).toBe(true);
    expect(client.region('main').confirm).toEqual(confirm);
    expect(client.region('main').view?.data).toMatchObject({
      tasks: [
        { uuid: TASK_A, status: 'done' },
        { uuid: TASK_B, status: 'open' },
      ],
    });
    await end.flush();
    end.release('completeTasks');
    expect(await confirming).toMatchObject({ kind: 'stayed' });
    expect(client.region('main').expected).toBeUndefined();
    expect(client.region('main').confirm).toBeUndefined();
  });

  test('замечания при итоге — от области: отвергнутая форма, затем жест с итогом в той же области', async () => {
    const { client } = await listed(completing());
    await client.submit('main', 'create', { title: '' });
    const { issues } = client.region('main');
    expect(issues).not.toEqual([]);
    const rev = client.region('main').view?.revision ?? 0;

    const acting = client.submitInput(
      'main',
      'open',
      { taskId: TASK_B },
      rev,
      finished(TASK_B),
    );

    expect(client.region('main').expected).toBe(true);
    expect(client.region('main').issues).toEqual(issues);
    await acting;
  });

  test('итог не по схеме данных экрана: итога нет, в faults — один сбой фиксированным текстом без данных; вызов ушёл', async () => {
    const { client, end, faults, rev } = await carded();
    const weird = (view: InstanceView) => ({
      ...v.parse(CardData, view.data),
      status: 'weird',
    });

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      weird,
    );

    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
    await end.flush();
    expect(end.names()).toContain('completeTask');
    end.release('completeTask');
    expect(await acting).toMatchObject({ kind: 'stayed' });
    expect(
      faults.map((fault) => ({
        node: fault.node,
        error: (fault.error as Error).message,
      })),
    ).toEqual([{ node: CARD_ID, error: PAGE_FAULTS.expected }]);
    expect(faults[0]?.error).not.toHaveProperty('cause');
    expect(JSON.stringify(faults)).not.toContain('weird');
    expect(String(faults[0]?.error)).not.toContain('weird');
  });

  test('лишний ключ в итоге отброшен схемой: значения журнала — данные JSON', async () => {
    const { client, end, rev } = await carded();
    const seen: { state: PageViewState; json: string }[] = [];
    client.source('side').subscribe((state) => {
      seen.push({ state, json: JSON.stringify(state) });
    });

    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      (view) => ({ ...completed(view), extra: () => 'функция' }),
    );

    expect(client.region('side').expected).toBe(true);
    expect(client.region('side').view?.data).toEqual({
      ...stateOf(TASK_A, 'Хлеб', 'open'),
      status: 'done',
    });
    await end.flush();
    end.release('completeTask');
    await acting;
    expect(seen.some((s) => s.state.expected === true)).toBe(true);
    for (const { state, json } of seen) {
      expect(JSON.parse(json)).toEqual(state);
      expect(JSON.stringify(state)).toBe(json);
    }
  });

  test('без итога: жест в четыре параметра — итог не показан, вид прежний до ответа', async () => {
    const { client, end, rev } = await carded();
    const before = client.region('side');

    const acting = client.submitInput('side', 'complete', undefined, rev);

    expect(client.region('side')).toBe(before);
    expect(client.region('side').expected).toBeUndefined();
    await end.flush();
    expect(statusOf(client.region('side'))).toBe('open');
    end.release('completeTask');
    expect(await acting).toMatchObject({ kind: 'stayed' });
  });
});

// Локальная доска: строки задач и жест «Выполнить» со входом — какую задачу.
// Учебная сторис такого действия не имеет; итог виден в строке задачи.

const BoardRow = v.object({
  uuid: F.uuid('задачи'),
  title: v.pipe(v.string(), v.description('Название задачи')),
  status: v.pipe(v.picklist(['open', 'done']), v.description('Статус задачи')),
});

const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Строки задач с выполнением по одной.',
  reads: [ListTasksUcDef],
  data: v.object({
    tasks: v.pipe(v.array(BoardRow), v.description('Задачи доски')),
  }),
  actions: {
    finish: {
      label: 'Выполнить',
      description: 'Отмечает задачу доски выполненной.',
      input: v.object({ taskId: F.uuid('задачи') }),
      uc: CompleteTaskUcDef,
    },
  },
});

type BoardData = v.InferOutput<typeof BoardScreenDef.data>;

class BoardCode extends ScreenCode<typeof BoardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof BoardScreenDef>> = {
    finish: {
      command: ({ input }) => ({ taskId: input.taskId }),
      done: () => BoardScreenDef.at({}),
    },
  };

  override async load({
    read,
  }: LoadContext<typeof BoardScreenDef>): Promise<
    Result<BoardData, DomainError>
  > {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    return ok({
      tasks: listed.value.flatMap((task) =>
        task.status === 'open' || task.status === 'done'
          ? [{ uuid: task.uuid, title: task.title, status: task.status }]
          : [],
      ),
    });
  }

  /** Выполнить можно, пока есть открытая задача. */
  override readonly availability = {
    finish: ({ data }: { readonly data: BoardData }) =>
      data.tasks.some((t) => t.status === 'open')
        ? ({ kind: 'available' } as const)
        : ({ kind: 'disabled', text: 'Открытых задач нет' } as const),
  };
}

const BoardUiModuleDef = UiModuleDef.define({
  name: 'tasks',
  label: 'Задачи',
  description: 'Доска задач.',
  screens: [BoardScreenDef],
  stories: [],
});

const BoardSetDef = UiSetDef.define({
  name: 'boardUi',
  label: 'Набор доски',
  description: 'Локальная доска задач с выполнением по одной.',
  app: ExampleAppDef,
  modules: [BoardUiModuleDef],
});

const BoardAppDef = UiAppDef.define({
  name: 'boardPages',
  label: 'Доска на страницах',
  description: 'Приложение страниц доски задач.',
  set: BoardSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Доска',
      description: 'Доска задач.',
      address: BoardScreenDef.at({}),
    },
  },
});

/** Вкладка доски: доска в `main`, выполнение задачи — по `release`. */
const boarded = async (end = completing()) => {
  const client = new PageClient({
    app: BoardAppDef,
    codes: AppCodeLoaders.of(BoardAppDef, [
      CodeLoaders.of(BoardUiModuleDef, [
        CodeLoader.screen(BoardScreenDef, async () => new BoardCode()),
      ]),
    ]),
    routes: [],
    end,
    observer: new MemoryUiObserver(),
    clock: new ManualPageClock(),
  });
  await client.route('/tasks/board');
  return { client, end, rev: client.region('main').view?.revision ?? 0 };
};

const rowsOf = (state: PageViewState) =>
  v.parse(TasksData, state.view?.data).tasks.map((task) => task.status);

describe('PageClient — ожидаемый итог на доске', () => {
  test('жест со входом: строка B выполнена до ответа, A и C как были; после ответа — данные сервера', async () => {
    const { client, end, rev } = await boarded();
    expect(rowsOf(client.region('main'))).toEqual(['open', 'open', 'done']);

    const acting = client.submitInput(
      'main',
      'finish',
      { taskId: TASK_B },
      rev,
      finished(TASK_B),
    );

    expect(client.region('main').expected).toBe(true);
    expect(rowsOf(client.region('main'))).toEqual(['open', 'done', 'done']);
    await end.flush();
    end.release('completeTask');
    expect(await acting).toEqual({ kind: 'stayed', revision: rev + 1 });
    expect(client.region('main').expected).toBeUndefined();
    expect(rowsOf(client.region('main'))).toEqual(['open', 'done', 'done']);
    expect(end.calls().find((c) => c.uc === 'completeTask')).toMatchObject({
      input: { taskId: TASK_B },
    });
  });

  test('два действия подряд в одной области: пока итог первого показан, второе недоступно и не уходит; формы действий отключены; после ответа второе проходит', async () => {
    const { client, end, rev } = await boarded();
    const first = client.submitInput(
      'main',
      'finish',
      { taskId: TASK_A },
      rev,
      finished(TASK_A),
    );
    await end.flush();

    const second = client.submitInput(
      'main',
      'finish',
      { taskId: TASK_B },
      rev,
      finished(TASK_B),
    );

    expect(await soon(second, end)).toBe('разрешён');
    expect(await second).toEqual({ kind: 'unavailable', reason: 'disabled' });
    expect(end.names().filter((name) => name === 'completeTask')).toHaveLength(
      1,
    );
    expect(client.region('main').expected).toBe(true);
    expect(rowsOf(client.region('main'))).toEqual(['done', 'open', 'done']);
    const forms = new PageFormSets(BoardSetDef).of(client.region('main'));
    expect(forms.forms.find((form) => form.name === 'finish')?.available).toBe(
      false,
    );
    end.release('completeTask');
    expect(await first).toMatchObject({ kind: 'stayed' });
    expect(client.region('main').expected).toBeUndefined();

    const again = await client.submitInput(
      'main',
      'finish',
      { taskId: TASK_B },
      client.region('main').view?.revision ?? 0,
      finished(TASK_B),
    );

    expect(again).toMatchObject({ kind: 'stayed' });
    expect(rowsOf(client.region('main'))).toEqual(['done', 'done', 'done']);
  });

  test('второе «Да», пока первое идёт, получает его исход без нового вызова и заметки', async () => {
    const end = completing().hold('completeTasks');
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    const rev = client.region('main').view?.revision ?? 0;
    await client.submitInput('main', 'completeSelected', {}, rev);
    const confirming = client.confirm('main', finished(TASK_A));
    await end.flush();

    const twice = client.confirm('main', finished(TASK_A));

    expect(await soon(twice, end)).toBe('ждёт');
    expect(client.region('main').note).toBeUndefined();
    end.release('completeTasks');
    expect(await twice).toBe(await confirming);
    expect(end.names().filter((name) => name === 'completeTasks')).toHaveLength(
      1,
    );
  });

  test('форма области, пока итог показан, недоступна: исход сразу, вызова нет, заметка', async () => {
    const { client, end, rev } = await carded();
    const acting = client.submitInput(
      'side',
      'complete',
      undefined,
      rev,
      completed,
    );
    await end.flush();

    const formed = client.submit('side', 'assign', { assigneeId: testUuid(2) });

    expect(await soon(formed, end)).toBe('разрешён');
    expect(await formed).toEqual({ kind: 'unavailable', reason: 'disabled' });
    expect(end.names()).not.toContain('assignTask');
    expect(client.region('side').note).toBe(PAGE_NOTES.unavailable);
    end.release('completeTask');
    await acting;
  });

  test('локальное действие, пока итог показан, не блокируется: ждёт очереди экземпляра и меняет состояние', async () => {
    const end = completing().hold('completeTasks');
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    const rev = client.region('main').view?.revision ?? 0;
    await client.submitInput('main', 'completeSelected', {}, rev);
    const confirming = client.confirm('main', finished(TASK_A));
    await end.flush();
    expect(client.region('main').expected).toBe(true);

    const toggled = client.local('main', 'toggle', { taskId: TASK_B });

    expect(await soon(toggled, end)).toBe('ждёт');
    end.release('completeTasks');
    await confirming;
    expect(await toggled).toEqual({ kind: 'changed' });
  });
});

describe('PageClient — ожидаемый итог в двух областях', () => {
  /** Список с выбором Хлеба в `main` под вопросом подтверждения и карточка Молока в `side`. */
  const paired = async (end: StubEnd) => {
    const t = await listed(end.hold('completeTasks'));
    await t.client.submit('main', 'open', { taskId: TASK_B });
    await t.client.local('main', 'toggle', { taskId: TASK_A });
    const main = t.client.region('main').view?.revision ?? 0;
    await t.client.submitInput('main', 'completeSelected', {}, main);
    return { ...t, side: t.client.region('side').view?.revision ?? 0 };
  };

  test('два действия подряд в разных областях: итоги независимы, соседняя область не ждёт', async () => {
    const { client, end, side } = await paired(completing());

    const listing = client.confirm('main', finished(TASK_A));
    const carding = client.submitInput(
      'side',
      'complete',
      undefined,
      side,
      completed,
    );

    expect(client.region('main').expected).toBe(true);
    expect(client.region('side').expected).toBe(true);
    expect(client.region('main').view?.data).toMatchObject({
      tasks: [
        { uuid: TASK_A, status: 'done' },
        { uuid: TASK_B, status: 'open' },
      ],
    });
    expect(client.region('side').view?.data).toMatchObject({
      uuid: TASK_B,
      status: 'done',
    });
    await end.flush();
    expect(end.names()).toContain('completeTasks');
    expect(end.names()).toContain('completeTask');
    end.release('completeTask');
    expect(await carding).toMatchObject({ kind: 'stayed' });
    expect(client.region('side').expected).toBeUndefined();
    expect(client.region('main').expected).toBe(true);
    end.release('completeTasks');
    expect(await listing).toMatchObject({ kind: 'stayed' });
    expect(client.region('main').expected).toBeUndefined();
  });

  test('отказ карточки — откат только side; итог main держится', async () => {
    const { client, end, side } = await paired(
      completing(err(ErrorDef.serialize(denied))),
    );
    const listing = client.confirm('main', finished(TASK_A));
    const carding = client.submitInput(
      'side',
      'complete',
      undefined,
      side,
      completed,
    );
    await end.flush();

    end.release('completeTask');

    expect(await carding).toMatchObject({ kind: 'refused' });
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('open');
    expect(client.region('side').note).toBe(ErrorText.of(denied).summary);
    expect(client.region('main').expected).toBe(true);
    end.release('completeTasks');
    await listing;
  });

  test('отказ первого при живом втором: main без итога с заметкой отказа, side с итогом; затем второе — успех', async () => {
    const end = completing().answer(
      'completeTasks',
      err(ErrorDef.serialize(denied)),
    );
    const { client, side } = await paired(end);
    const listing = client.confirm('main', finished(TASK_A));
    const carding = client.submitInput(
      'side',
      'complete',
      undefined,
      side,
      completed,
    );
    await end.flush();

    end.release('completeTasks');

    expect(await listing).toMatchObject({ kind: 'refused' });
    expect(client.region('main').expected).toBeUndefined();
    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
    expect(rowsOf(client.region('main'))).toEqual(['open', 'open']);
    expect(client.region('side').expected).toBe(true);
    expect(statusOf(client.region('side'))).toBe('done');
    end.release('completeTask');
    expect(await carding).toMatchObject({ kind: 'stayed' });
    expect(client.region('side').expected).toBeUndefined();
    expect(statusOf(client.region('side'))).toBe('done');
  });
});

describe('PageClient — отрезанная ветка приложения', () => {
  /** Страничное приложение без сторис карточки пользователя. */
  const TrimmedPagesAppDef = UiAppDef.define({
    name: 'trimmedPages',
    label: 'Урезанное приложение',
    description: 'Страницы без просмотра карточки пользователя.',
    set: ExampleUiSetDef,
    channel: PAGE_CHANNEL,
    stories: [
      StartWorkStoryDef,
      PlanTasksStoryDef,
      FinishTasksStoryDef,
      FollowAssignedStoryDef,
    ],
    entries: ExamplePagesUiAppDef.entries,
  });
  const ROW = {
    ...stateOf(TASK_A, 'Хлеб', 'open'),
    ownerId: testUuid(9),
    assignment: { assigneeId: SUBJECT_ID, assignedAt: AT },
  };
  const client = async () => {
    let requests = 0;
    const page = new PageClient({
      app: TrimmedPagesAppDef,
      codes: exampleCodes({}, TrimmedPagesAppDef),
      routes: examplePagesRoutes,
      end: new StubEnd().answer('listAssignedTasks', ok([ROW])),
      observer: new MemoryUiObserver(),
      clock: new ManualPageClock(),
      reviveSubject,
      requestIds: () => {
        requests += 1;
        return `r-${requests}`;
      },
    });
    await page.route('/assigned');
    return page;
  };

  test('у «Поручения» нет действия карточки исполнителя', async () => {
    const actions = (await client()).region('main').view?.actions;
    const names = actions?.map((action) => action.name);

    expect(names).toEqual(['completeSelected', 'close']);
  });

  test('сигнал по отрезанному действию — unavailable/unknown', async () => {
    const outcome = await (await client()).submit('main', 'openAssignee', {});

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'unknown' });
  });
});

// Причина отключённого действия — в форме области: вид решает, форма области
// несёт текст отказа как `reason`; доступное действие причины не имеет.

const forms = (client: PageClient, set: AnyUiSetDef = ExampleUiSetDef) =>
  new PageFormSets(set).of(client.region('main')).forms;

const formOn = (
  client: PageClient,
  name: string,
  set: AnyUiSetDef = ExampleUiSetDef,
) => {
  const form = forms(client, set).find((candidate) => candidate.name === name);
  if (form === undefined) throw new Error(`нет формы ${name}`);
  return form;
};

describe('PageClient — причина отключённого действия в форме', () => {
  test('основание «своё условие экрана»: все задачи доски выполнены — форма available false, reason — текст кода', async () => {
    const done = TASKS.map((task) => ({ ...task, status: 'done' }));
    const { client } = await boarded(
      new StubEnd().answer('listTasks', ok(done)),
    );

    expect(formOn(client, 'finish', BoardSetDef)).toMatchObject({
      available: false,
      reason: 'Открытых задач нет',
    });
  });
});

// Доска, где выполнение уводит на другой экран, пока доска открыта: после
// `moved` ревизия прежнего экземпляра не меняется и повтор не отсекает.
const NextScreenDef = ScreenDef.define({
  name: 'boardNext',
  label: 'Дальше',
  description: 'Экран после выполнения.',
  reads: [ListTasksUcDef],
  data: v.object({}),
});

const MovingBoardScreenDef = ScreenDef.define({
  name: BoardScreenDef.name,
  label: BoardScreenDef.label,
  description: BoardScreenDef.description,
  reads: BoardScreenDef.reads,
  data: BoardScreenDef.data,
  actions: {
    finish: { ...BoardScreenDef.actions.finish, to: () => [NextScreenDef] },
  },
});

class MovingBoardCode extends ScreenCode<typeof MovingBoardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof MovingBoardScreenDef>> =
    {
      finish: {
        command: ({ input }) => ({ taskId: input.taskId }),
        done: () => NextScreenDef.at({}),
      },
    };

  override async load() {
    return ok({ tasks: [] });
  }
}

class NextCode extends ScreenCode<typeof NextScreenDef> {
  override async load() {
    return ok({});
  }
}

const MovingBoardUiModuleDef = UiModuleDef.define({
  name: 'tasks',
  label: 'Задачи',
  description: 'Доска задач с переходом.',
  screens: [MovingBoardScreenDef, NextScreenDef],
  stories: [],
});

const MovingBoardAppDef = UiAppDef.define({
  name: 'movingBoardPages',
  label: 'Доска с переходом',
  description: 'Приложение страниц доски с переходом.',
  set: UiSetDef.define({
    name: 'movingBoardUi',
    label: 'Набор доски',
    description: 'Локальная доска с переходом после выполнения.',
    app: ExampleAppDef,
    modules: [MovingBoardUiModuleDef],
  }),
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Доска',
      description: 'Доска задач.',
      address: MovingBoardScreenDef.at({}),
    },
  },
});

const movingBoard = async () => {
  const end = completing();
  const client = new PageClient({
    app: MovingBoardAppDef,
    codes: AppCodeLoaders.of(MovingBoardAppDef, [
      CodeLoaders.of(MovingBoardUiModuleDef, [
        CodeLoader.screen(
          MovingBoardScreenDef,
          async () => new MovingBoardCode(),
        ),
        CodeLoader.screen(NextScreenDef, async () => new NextCode()),
      ]),
    ]),
    routes: [],
    end,
    observer: new MemoryUiObserver(),
    clock: new ManualPageClock(),
  });
  await client.route('/tasks/board');
  return { client, end };
};

describe('одна запись на нажатие', () => {
  const card = async () => {
    const end = new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('completeTask', ok({}))
      .answer('completeTasks', ok({}))
      .answer('createTask', ok({ taskId: TASK_A }));
    const { client } = await listed(end);
    await client.submit('main', 'open', { taskId: TASK_A });
    await end.flush();
    /** Вызовы `uc` вместе с ключом запроса. */
    const done = (uc: string, from = end) =>
      from.calls().filter((c) => c.uc === uc) as (UcCall & {
        readonly requestId: string;
      })[];
    return { client, end, done };
  };

  test('два submit с пустым входом — один вызов, исход общий', async () => {
    const { client, end, done } = await card();
    end.hold('completeTask');

    const first = client.submit('side', 'complete', {});
    const second = client.submit('side', 'complete', {});
    await end.flush();
    expect(done('completeTask')).toHaveLength(1);
    end.release('completeTask');

    expect(await second).toBe(await first);
  });

  // Второй вызов с тем же экземпляром ядро отсекает ревизией — это прежнее
  // поведение; здесь важно, что разный вход не получает чужой исход.
  test('два submit действия с выходом с экрана — один вызов', async () => {
    const { client, end, done } = await card();
    end.hold('createTask');

    const first = client.submit('main', 'create', { title: 'Хлеб' });
    const second = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    end.release('createTask');

    await end.flush();
    expect(done('createTask')).toHaveLength(1);
    expect(await second).toBe(await first);
  });

  test('два submitInput действия, уводящего на другой экран, — один вызов', async () => {
    const { client, end } = await movingBoard();
    end.hold('completeTask');
    const revision = client.region('main').view?.revision ?? 0;
    const press = () =>
      client.submitInput('main', 'finish', { taskId: TASK_A }, revision);

    const first = press();
    const second = press();
    await end.flush();
    end.release('completeTask');
    await end.flush();
    end.release('completeTask');

    expect(await first).toMatchObject({ kind: 'moved' });
    await second;
    expect(end.names().filter((name) => name === 'completeTask')).toHaveLength(
      1,
    );
    expect(await second).toBe(await first);
  });

  test('два submitInput с разным входом — у каждого свой исход', async () => {
    const { client, end, done } = await card();
    end.hold('completeTask');
    const { revision } = client.region('main').view ?? { revision: 0 };

    const first = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      revision,
    );
    const second = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_B },
      revision,
    );
    await end.flush();

    end.release('completeTask');

    expect(await first).toMatchObject({ kind: 'stayed' });
    expect(await second).toMatchObject({ kind: 'stale' });
    expect(done('completeTask')).toHaveLength(1);
  });

  test('повторный submitInput с ожидаемым итогом получает исход первого, не отказ', async () => {
    const { client, end, done } = await card();
    end.hold('completeTask');
    const view = client.region('main').view;
    if (view === undefined) throw new Error('нет вида');
    const press = () =>
      client.submitInput(
        'main',
        'complete',
        { taskId: TASK_A },
        view.revision,
        (shown) => shown.data,
      );

    const first = press();
    const second = press();
    await end.flush();
    end.release('completeTask');

    expect(done('completeTask')).toHaveLength(1);
    expect(await second).toBe(await first);
  });

  test.each([
    ['без ожидаемого итога', false],
    ['с ожидаемым итогом', true],
  ])('два confirm подряд, %s — один вызов', async (_name, expected) => {
    const { client, end, done } = await card();
    await client.local('main', 'toggle', { taskId: TASK_B });
    await client.submit('main', 'completeSelected', {});
    end.hold('completeTasks');
    const press = () =>
      client.confirm('main', expected ? (shown) => shown.data : undefined);

    const first = press();
    const second = press();
    await end.flush();
    end.release('completeTasks');

    expect(await second).toBe(await first);
    expect(done('completeTasks')).toHaveLength(1);
  });

  test('после ответа новое нажатие — новый вызов с новым ключом', async () => {
    const { client, done } = await card();

    await client.submit('side', 'complete', {});
    await client.submit('side', 'complete', {});

    const [first, second] = done('completeTask');
    expect(done('completeTask')).toHaveLength(2);
    expect(second?.requestId).not.toBe(first?.requestId);
  });

  test('после обрыва новое нажатие не получает прежний исход', async () => {
    const { client, end, done } = await card();
    end.hold('completeTask');
    const first = client.submit('side', 'complete', {});
    await end.flush();
    end.drop();
    const lost = await first;
    const next = nextEnd().answer('completeTask', ok({}));
    await client.attach(next);
    await next.flush();

    const again = await client.submit('side', 'complete', {});

    expect(again).not.toBe(lost);
    expect(done('completeTask')).toHaveLength(1);
    const repeat = done('completeTask', next);
    expect(repeat).toHaveLength(1);
    expect(repeat[0]?.requestId).not.toBe(done('completeTask')[0]?.requestId);
  });
});

describe('PageClient.call (D-UI-238)', () => {
  const create = () => tab(new StubEnd().answer('createTask', ok({ id: 'x' })));

  test('ответ сервера — done со значением; на проводе — модуль операции и ключ запроса', async () => {
    const t = create();

    const outcome = await t.client.call(CreateTaskUcDef, { title: 'Хлеб' });

    expect(outcome).toMatchObject({ kind: 'done', value: { id: 'x' } });
    expect(t.end.calls()).toEqual([
      {
        module: 'todo',
        uc: 'createTask',
        input: { title: 'Хлеб' },
        requestId: 'r-1',
      },
    ]);
  });

  test('refused несёт ключ, с которым ушёл вызов: свой и заданный', async () => {
    const t = tab(
      new StubEnd().answer('createTask', err(ErrorDef.serialize(denied))),
    );
    const input = { title: 'Хлеб' };

    const own = await t.client.call(CreateTaskUcDef, input);
    const given = await t.client.call(CreateTaskUcDef, input, {
      requestId: 'k-1',
    });

    expect(own).toMatchObject({ kind: 'refused', requestId: 'r-1' });
    expect(given).toMatchObject({ kind: 'refused', requestId: 'k-1' });
  });

  test('отказ сервера — refused с текстом', async () => {
    const t = tab(
      new StubEnd().answer('createTask', err(ErrorDef.serialize(denied))),
    );

    const outcome = await t.client.call(CreateTaskUcDef, { title: 'Хлеб' });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.ACCESS_DENIED.code },
    });
  });

  test('без связи — unsent: на провод не ушло', async () => {
    const t = create();
    t.end.drop();

    const outcome = await t.client.call(CreateTaskUcDef, { title: 'Хлеб' });

    expect(outcome).toEqual({ kind: 'unsent' });
    expect(t.end.sent).toEqual([]);
    expect(t.end.afterBreak).toEqual([]);
  });

  test('обрыв после отправки — unknown с ключом, повторной отправки нет', async () => {
    const t = tab(
      new StubEnd().answer('createTask', ok({})).hold('createTask'),
    );

    const pending = t.client.call(CreateTaskUcDef, { title: 'Хлеб' });
    t.end.drop();
    const outcome = await pending;

    expect(outcome).toEqual({ kind: 'unknown', requestId: 'r-1' });
    expect(t.end.calls()).toHaveLength(1);
    expect(t.end.afterBreak).toEqual([]);
  });

  test('новый конец при вызове в пути — unknown; на новый конец вызов не уходит', async () => {
    const t = tab(
      new StubEnd().answer('createTask', ok({})).hold('createTask'),
    );
    const next = new StubEnd();

    const pending = t.client.call(CreateTaskUcDef, { title: 'Хлеб' });
    await t.client.attach(next);
    const outcome = await pending;

    expect(outcome).toEqual({ kind: 'unknown', requestId: 'r-1' });
    expect(next.calls()).toEqual([]);
  });

  test('заданный ключ уходит на провод', async () => {
    const t = create();

    await t.client.call(
      CreateTaskUcDef,
      { title: 'Хлеб' },
      { requestId: 'k-7' },
    );

    expect(t.end.calls()).toMatchObject([{ requestId: 'k-7' }]);
  });

  test('операции нет в приложении — бросок, сообщений нет', async () => {
    const t = create();
    const foreign: typeof CreateTaskUcDef = Object.create(CreateTaskUcDef);

    const call = t.client.call(foreign, { title: 'Хлеб' });

    await expect(call).rejects.toThrow('createTask');
    expect(t.end.sent).toEqual([]);
  });

  test('вход не по схеме провода — отказ промиса: это дефект, не исход', async () => {
    const t = create();

    const call = t.client.call(CreateTaskUcDef, {
      title: 'x'.repeat(100_000),
    });

    await expect(call).rejects.toThrow('длиннее');
    expect(t.end.sent).toEqual([]);
  });
});

// D-UI-249: «Повторить» открывает последний адрес области в ней же — и когда
// экран так и не показан. Шагом истории повтор не бывает.
// Здесь проверяется договор клиента: загрузчик-подмена при повторе отвечает.
// Настоящий `import()` браузер помнит неудачным — там нужна перезагрузка
// страницы (D-UI-288, browser/example-web-app-first-words).
describe('PageClient.retry — экран так и не показан', () => {
  /** Поручения в `main` по URL: ссылкой они открываются в `side`. */
  const unopened = async () => {
    const { codes, broken } = breakable();
    const history = new MemoryPageHistory('/assigned');
    const t = tab(answered(), codes, undefined, history);
    broken.add('assignedTasks');
    await expect(t.client.boot()).rejects.toThrow('не загрузился');
    return { ...t, broken, history };
  };

  test('код не приехал: признак failed; повтор — в той же области, не по размещению', async () => {
    const { client, broken, history } = await unopened();
    expect(client.region('main')).toMatchObject({
      status: 'empty',
      failed: true,
    });
    broken.clear();

    await client.retry('main');

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      address: ASSIGNED,
    });
    expect(client.region('main').failed).toBeUndefined();
    expect(client.region('side')).toEqual(EMPTY_REGION);
    expect(urlsOf(history)).toEqual(['/assigned']);
    expect(history.pushes).toBe(0);
  });

  test('код не приехал и второй раз: промис отклонён, повторить можно снова', async () => {
    const { client, broken } = await unopened();

    await expect(client.retry('main')).rejects.toThrow('не загрузился');
    expect(client.region('main').failed).toBe(true);
    broken.clear();
    await client.retry('main');

    expect(client.region('main').status).toBe('ready');
  });

  test('чтение без ответа: повтор читает заново, поздний ответ прежнего не показан и подписка снята', async () => {
    const end = answered().hold('listTasks');
    const history = new MemoryPageHistory('/');
    const { client } = tab(end, undefined, undefined, history);
    const booting = client.boot();
    await end.flush();
    const [first] = end.watches();

    const retrying = client.retry('main');
    await end.flush();
    expect(client.region('main').status).toBe('loading');
    expect(end.names()).toEqual(['listTasks', 'listTasks']);
    end.release('listTasks');
    await Promise.all([booting, retrying]);

    expect(client.region('main').status).toBe('ready');
    expect(end.unwatches()).toEqual([first as string]);
    expect(history.pushes).toBe(0);
  });

  test('прежняя загрузка отказала позже повтора — готовый экран на месте', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const screen = codes.screen.bind(codes);
    const gate = Promise.withResolvers<never>();
    let loads = 0;
    codes.screen = (def) => {
      loads += 1;
      return loads === 1 ? gate.promise : screen(def);
    };
    const { client } = tab(answered(), codes);
    const routing = client.route('/');

    await client.retry('main');
    gate.reject(new Error('поздно'));
    await expect(routing).rejects.toThrow('поздно');

    expect(client.region('main').status).toBe('ready');
    expect(client.region('main').note).toBeUndefined();
  });

  test('повтор после зависшей первой загрузки: следующий переход даёт запись истории', async () => {
    const end = answered().hold('listTasks');
    const history = new MemoryPageHistory('/');
    const { client } = tab(end, undefined, undefined, history);
    void client.boot();
    await end.flush();
    end.release('listTasks');
    end.answer('listTasks', ok(TASKS));
    await client.retry('main');

    await client.route('/assigned');

    expect(urlsOf(history)).toEqual(['/', '/assigned']);
    expect(regionsAt(history, 0)).toEqual(['main']);
  });

  test('панель не открылась: повтор в ней, запись истории та же', async () => {
    const { codes, broken } = breakable();
    const history = new MemoryPageHistory('/');
    const { client } = tab(answered(), codes, undefined, history);
    await client.boot();
    broken.add('assignedTasks');
    await expect(client.openLink(ASSIGNED)).rejects.toThrow();
    const pushes = history.pushes;
    broken.clear();

    await client.retry('side');

    expect(client.region('side').address).toEqual(ASSIGNED);
    expect(history.pushes).toBe(pushes);
    expect(urlsOf(history)).toEqual(['/', sideUrl('/assigned')]);
  });

  test('закрытая область и испорченная ссылка: повторять нечего, признака нет', async () => {
    const { client, end } = await listed(answered());
    await client.openLink(ASSIGNED);
    client.close('side');
    const calls = end.calls().length;

    await client.retry('side');
    expect(client.region('side')).toEqual(EMPTY_REGION);

    await client.openLink(ASSIGNED);
    await client.openLink({ screen: 'нет/такого', params: {} });
    await client.retry('side');

    expect(client.region('side')).toEqual({
      ...EMPTY_REGION,
      note: PAGE_NOTES.notFound,
    });
    expect(end.calls().length).toBe(calls + 1);
  });

  const silent = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
  const unanswered = [
    { name: 'сервис не ответил', error: silent },
    { name: 'сбой на сервере', error: CoreErrors.SERVER_INTERNAL.make() },
  ];

  test.each(unanswered)(
    'чтение не ответило ($name): отказ с failed, повтор читает заново',
    async ({ error }) => {
      const end = answered().answer(
        'listTasks',
        err(ErrorDef.serialize(error)),
      );
      const { client } = tab(end);
      await client.route('/');
      expect(client.region('main')).toMatchObject({
        status: 'refused',
        failed: true,
      });
      end.answer('listTasks', ok(TASKS));

      await client.retry('main');

      expect(client.region('main').status).toBe('ready');
      expect(client.region('main').failed).toBeUndefined();
    },
  );

  test('сигнал, а сервис молчит: экран прежний, failed нет', async () => {
    const { client, end } = await listed(answered());
    end.answer('listTasks', err(ErrorDef.serialize(silent)));

    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: 'behind',
    });
    expect(client.region('main').note).toBeUndefined();
    expect(client.region('main').failed).toBeUndefined();
  });

  test('отказ в доступе — это ответ: failed нет', async () => {
    const end = answered().answer('listTasks', err(ErrorDef.serialize(denied)));
    const { client } = tab(end);

    await client.route('/');

    expect(client.region('main').status).toBe('refused');
    expect(client.region('main').failed).toBeUndefined();
  });

  // Прежний экран закрывается отдельной публикацией: иначе «нет такой» на
  // месте готового экрана неотличимо от его выхода с заметкой.
  test('неразборчивый адрес в готовую область: сначала пуста, потом заметка', async () => {
    const { client } = await listed(answered());
    await client.openLink(ASSIGNED);
    const log = journal(client, 'side');

    await client.openLink({ screen: 'нет/такого', params: {} });

    expect(log.map((state) => [state.status, state.note])).toEqual([
      ['ready', undefined],
      ['empty', undefined],
      ['empty', PAGE_NOTES.notFound],
    ]);
    expect(client.region('side').failed).toBeUndefined();
  });

  test('без связи повтор ждёт соединения', async () => {
    const { client, end, broken } = await unopened();
    broken.clear();
    end.drop();

    const retrying = client.retry('main');
    expect(client.region('main')).toMatchObject({
      status: 'loading',
      stale: 'offline',
    });
    await client.attach(nextEnd());
    await retrying;

    expect(client.region('main').status).toBe('ready');
  });
});

// D-UI-248: отказ, после которого действие могло записаться. Область говорит
// об этом и даёт проверить — мягким чтением по нажатию.
describe('PageClient.check — действие могло записаться', () => {
  const silent = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
  const silence = err(ErrorDef.serialize(silent));
  const UNSURE = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;
  const SAID = about(CREATE, `${ErrorText.of(silent).summary}. ${UNSURE}`);
  const FAILED = about(
    CREATE,
    `${PAGE_NOTES.unchecked}: ${ErrorText.of(silent).summary}. ${UNSURE}`,
  );
  const conflict = (reason: 'input' | 'executed' | 'in_progress') =>
    CoreErrors.REQUEST_CONFLICT.make({ requestId: 'draft-5', reason });

  /** Задача создавалась, ответ — `error`; дальше список читается с `next`. */
  const doubtful = async (error: DomainError = silent) => {
    const end = answered().answer('createTask', err(ErrorDef.serialize(error)));
    const t = await listed(end);
    await t.client.submit('main', 'create', { title: 'Яйца' });
    return t;
  };
  const NEXT = [...TASKS, stateOf(testUuid(4), 'Яйца', 'open')];
  const reads = (end: StubEnd) =>
    end.names().filter((name) => name === 'listTasks').length;

  test.each([
    { name: 'сервис не ответил', error: silent, note: SAID },
    {
      name: 'сбой на сервере',
      error: CoreErrors.SERVER_INTERNAL.make(),
      note: about(
        CREATE,
        `${ErrorText.of(CoreErrors.SERVER_INTERNAL.make()).summary}. ${UNSURE}`,
      ),
    },
    {
      name: 'прошлая ещё идёт',
      error: conflict('in_progress'),
      note: about(CREATE, `${FORM_TEXTS.stillRunning} ${FORM_TEXTS.check}`),
    },
  ])('$name: слова и признак, область сама не читается', async (row) => {
    const { client, end } = await doubtful(row.error);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      note: row.note,
      check: true,
    });
    expect(reads(end)).toBe(1);
  });

  test.each([denied, conflict('executed')])(
    'исход известен — текст отказа, проверять нечего',
    async (error) => {
      const { client, end } = await doubtful(error);

      expect(client.region('main').note).toBe(ErrorText.of(error).summary);
      expect(client.region('main').check).toBeUndefined();
      await client.check('main');
      expect(reads(end)).toBe(1);
    },
  );

  test('прочиталось: свежий экран, «Экран обновлён», признак остаётся', async () => {
    const { client, end } = await doubtful();
    end.answer('listTasks', ok(NEXT));

    await client.check('main');

    const state = client.region('main');
    expect(state).toMatchObject({ status: 'ready', refreshing: false });
    expect(JSON.stringify(state.view?.data)).toContain('Яйца');
    expect(state).toMatchObject({
      note: about(CREATE, PAGE_NOTES.checked),
      check: true,
    });
    expect(end.watches()).toHaveLength(2);
    expect(end.unwatches()).toHaveLength(1);
    // Прочитанное не говорит «не записалось»: проверить можно ещё раз.
    await client.check('main');
    expect(reads(end)).toBe(3);
  });

  test('неудачная проверка после удачной — снова слова сомнения', async () => {
    const { client, end } = await doubtful();
    await client.check('main');
    end.answer('listTasks', silence);

    await client.check('main');

    expect(client.region('main')).toMatchObject({ note: FAILED, check: true });
  });

  test('сервис молчит и при чтении: прежний экран, причина в заметке, проверить можно снова', async () => {
    const { client, end } = await doubtful();
    const { view } = client.region('main');
    end.answer('listTasks', silence);
    const log = journal(client, 'main');

    await client.check('main');
    await client.check('main');

    const state = client.region('main');
    expect(state.view).toEqual(view);
    expect(state).toMatchObject({ note: FAILED, check: true });
    expect(statuses(log)).toEqual(log.map(() => 'ready'));
    // Прежний экземпляр жив: сигнал его перечитывает.
    end.answer('listTasks', ok(NEXT));
    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));
    expect(JSON.stringify(client.region('main').view?.data)).toContain('Яйца');
    expect(client.region('main')).toMatchObject({ note: FAILED, check: true });
  });

  test('код экрана не приехал — прежний экран, «Экран недоступен»', async () => {
    const { codes, broken } = breakable();
    const end = answered().answer('createTask', silence);
    const { client } = tab(end, codes);
    await client.route('/');
    await client.submit('main', 'create', { title: 'Яйца' });
    broken.add('taskList');

    await client.check('main');

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      check: true,
      note: about(
        CREATE,
        `${PAGE_NOTES.unchecked}: ${PAGE_NOTES.failed}. ${UNSURE}`,
      ),
    });
  });

  // `REQUEST_CONFLICT` — из тех, после которых действие «могло записаться»,
  // но для чтения это ответ: предикат у чтения свой.
  test.each([
    { name: 'нет доступа', error: denied },
    { name: 'конфликт ключа', error: conflict('in_progress') },
  ])(
    'определённый отказ чтения ($name) — ответ: он вместо экрана, заметки нет',
    async ({ error }) => {
      const { client, end } = await doubtful();
      end.answer('listTasks', err(ErrorDef.serialize(error)));

      await client.check('main');

      const state = client.region('main');
      expect(state.status).toBe('refused');
      expect([state.note, state.check]).toEqual([undefined, undefined]);
      expect(state.failed).toBeUndefined();
    },
  );

  test('сбой сервера при чтении — не ответ: прежний экран', async () => {
    const { client, end } = await doubtful();
    const { view } = client.region('main');
    end.answer(
      'listTasks',
      err(ErrorDef.serialize(CoreErrors.SERVER_INTERNAL.make())),
    );

    await client.check('main');

    expect(client.region('main').view).toEqual(view);
    expect(client.region('main').check).toBe(true);
  });

  test('второе нажатие, пока читается, — то же чтение', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');

    const both = [client.check('main'), client.check('main')];
    await end.flush();
    expect(client.region('main')).toMatchObject({
      refreshing: true,
      note: SAID,
      check: true,
    });
    end.release('listTasks');
    await Promise.all(both);

    expect(reads(end)).toBe(2);
  });

  test('действие, начатое во время чтения, главнее: его исход виден, прочитанное отброшено', async () => {
    const { client, end } = await doubtful();
    end.answer('createTask', err(ErrorDef.serialize(denied)));
    end.hold('listTasks').hold('createTask');
    const checking = client.check('main');
    const again = client.submit('main', 'create', { title: 'Соль' });
    await end.flush();
    end.release('listTasks');
    await checking;
    expect(client.region('main').refreshing).toBe(false);

    end.release('createTask');
    await again;

    expect(client.region('main').note).toBe(DENIED_EARLIER);
    expect(client.region('main').check).toBe(true);
  });

  test('выбор во время чтения цел: экран прочитан ещё раз', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    await client.local('main', 'toggle', { taskId: TASK_A });
    end.answer('listTasks', ok(NEXT));
    end.release('listTasks');
    await checking;

    const { view, note, check } = client.region('main');
    expect(view?.state).toEqual({ selected: [TASK_A] });
    expect(JSON.stringify(view?.data)).toContain('Яйца');
    expect([note, check]).toEqual([about(CREATE, PAGE_NOTES.checked), true]);
  });

  test('действие во время чтения после input: видны оба, и после обрыва тоже', async () => {
    const { client, end } = await doubtful();
    end.answer('createTask', err(ErrorDef.serialize(conflict('input'))));
    end.hold('listTasks');
    const sending = client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    end.answer('createTask', err(ErrorDef.serialize(denied)));
    end.hold('createTask');
    const again = client.submit('main', 'create', { title: 'Соль' });
    await end.flush();
    end.release('listTasks');
    await sending;
    end.release('createTask');
    await again;
    expect(client.region('main').note).toBe(DENIED_EARLIER);

    end.drop();
    await client.attach(nextEnd());

    expect(client.region('main').note).toBe(DENIED_EARLIER);
    expect(client.region('main').check).toBe(true);
  });

  test('выбор во время чтения сомнения не снимает: чтение не ответило — «Проверить не удалось»', async () => {
    const { client, end } = await doubtful();
    end.answer('listTasks', silence).hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    await client.local('main', 'toggle', { taskId: TASK_A });
    end.release('listTasks');
    await checking;

    const state = client.region('main');
    expect(state).toMatchObject({ status: 'ready', refreshing: false });
    expect(state.view?.state).toEqual({ selected: [TASK_A] });
    expect([state.note, state.check]).toEqual([FAILED, true]);
  });

  test('текст отказа у поля формы: в заметке — только сомнение, и есть что проверить', async () => {
    const { client, end } = await rewriting();
    end.answer('createTask', silence);

    const outcome = await client.submit(
      'main',
      'register',
      { title: 'Хлеб' },
      undefined,
      { requestId: 'draft-1' },
    );

    expect(outcome).toMatchObject({ refusal: { field: 'title' } });
    expect(client.region('main')).toMatchObject({
      note: about('Зарегистрировать', UNSURE),
      check: true,
    });
  });

  test('действие без операции упало: записывать было нечего — его текст, без признака', async () => {
    const { client, code } = await rewriting();
    code.broken = true;

    const outcome = await client.submit('main', 'rename', { title: 'Хлеб' });

    if (outcome.kind !== 'refused') throw new Error(outcome.kind);
    expect(outcome.refusal.code).toBe(CoreErrors.SERVER_INTERNAL.code);
    expect(client.region('main').note).toBe(outcome.refusal.text);
    expect(client.region('main').check).toBeUndefined();
  });

  test('уход во время чтения: поздний ответ не показан, закрыт', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();

    await client.route('/assigned');
    end.release('listTasks');
    await checking;

    expect(client.region('main').address).toEqual(ASSIGNED);
    expect(client.region('main').note).toBeUndefined();
    expect(end.unwatches()).toHaveLength(2);
  });

  test('следующее действие, вопрос и выбор сомнения не снимают; удачный повтор того же — снимает', async () => {
    const { client, end } = await doubtful();
    await client.local('main', 'toggle', { taskId: TASK_A });
    expect(client.region('main')).toMatchObject({ note: SAID, check: true });

    const asked = await client.submit('main', 'completeSelected', {});
    expect(asked.kind).toBe('confirm');
    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });

    end.answer('createTask', ok({ taskId: TASK_A }));
    await client.submit('main', 'create', { title: 'Яйца' });
    expect(client.region('main').check).toBeUndefined();
  });

  test('сигнал перечитывания заметку и признак не трогает', async () => {
    const { client, end } = await doubtful();

    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));

    expect(client.region('main').view?.revision).toBe(2);
    expect(client.region('main')).toMatchObject({ note: SAID, check: true });
  });

  test('смена прав: область перечитана, заметка с признаком на месте', async () => {
    const { client, end } = await doubtful();

    await end.deliver({
      kind: 'context',
      context: { ...CONTEXT, subject: { uuid: SUBJECT_ID, roles: ['admin'] } },
    });

    expect(reads(end)).toBe(2);
    expect(client.region('main')).toMatchObject({ note: SAID, check: true });
  });

  test('обрыв: без связи проверять нечем, после неё — «могла записаться» и «Проверить»', async () => {
    const { client, end } = await doubtful();

    end.drop();
    expect(client.region('main')).toMatchObject({
      note: SAID,
      stale: 'offline',
    });
    expect(client.region('main').check).toBeUndefined();
    await client.check('main');
    expect(reads(end)).toBe(1);
    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });
  });

  test('обрыв посреди проверки — то же: прежний экран, затем перечитан', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();

    end.drop();
    await checking;
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: 'offline',
      refreshing: false,
      note: SAID,
    });
    expect(client.region('main').check).toBeUndefined();
    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });
  });

  test('обрыв посреди перечитывания после обрыва: признак не теряется', async () => {
    const { client, end } = await doubtful();
    end.drop();
    const second = nextEnd().hold('listTasks');
    const attaching = client.attach(second);
    await second.flush();
    second.drop();
    await attaching;
    expect(client.region('main').check).toBeUndefined();

    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });
  });

  test('обрыв посреди действия: после перечитывания «могла записаться» и «Проверить»', async () => {
    const end = answered().hold('createTask');
    const { client } = await listed(end);
    const sending = client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    end.drop();
    await sending;
    expect(client.region('main').check).toBeUndefined();

    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });
  });

  test('исход известен до обрыва — после перечитывания проверять нечего', async () => {
    const end = answered()
      .answer('createTask', err(ErrorDef.serialize(denied)))
      .hold('createTask');
    const { client } = await listed(end);
    const sending = client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    end.release('createTask');
    end.drop();
    await sending;

    await client.attach(nextEnd());

    expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
    expect(client.region('main').check).toBeUndefined();
  });

  test('отказ пришёл перед самым обрывом: его слова, затем «могла записаться»', async () => {
    const end = answered().answer('createTask', silence).hold('createTask');
    const { client } = await listed(end);
    const sending = client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    end.release('createTask');
    end.drop();
    await sending;
    expect(client.region('main').note).toBe(SAID);

    await client.attach(nextEnd());

    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    });
  });

  test('ключ занят другим входом, а сервис молчит: прежний экран и «Проверить»', async () => {
    const end = answered().answer(
      'createTask',
      err(ErrorDef.serialize(conflict('input'))),
    );
    const { client } = await listed(end);
    end.answer('listTasks', silence);

    await client.submit('main', 'create', { title: 'Яйца' });

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      check: true,
      note: about(
        CREATE,
        `${PAGE_NOTES.unchecked}: ${ErrorText.of(silent).summary}. ${FORM_TEXTS.superseded}`,
      ),
    });
    end.answer('listTasks', ok(TASKS));
    await client.check('main');
    expect(client.region('main')).toMatchObject({
      note: about(CREATE, PAGE_NOTES.checked),
      check: true,
    });
  });

  test('действие удалось, а перечитать экран не вышло: отказ чтения и слова, что выполнено', async () => {
    const { client, end } = await listed(answered());
    await client.submit('main', 'open', { taskId: TASK_B });
    end.answer('listTasks', silence);

    const outcome = await client.submit('side', 'assign', {
      assigneeId: testUuid(2),
    });

    expect(outcome.kind).toBe('stayed');
    expect(client.region('side')).toMatchObject({
      status: 'refused',
      note: about('Назначить', PAGE_NOTES.unread),
    });
    expect(client.region('side').check).toBeUndefined();
  });

  test('действие без операции удалось, а экран не перечитался — «выполнено» не пишется', async () => {
    const { client, code } = await rewriting();
    code.unreadable = true;

    const outcome = await client.submit('main', 'rename', { title: 'Хлеб' });

    expect(outcome.kind).toBe('stayed');
    expect(client.region('main').status).toBe('refused');
    expect(client.region('main').note).toBeUndefined();
  });

  test('ожидаемый итог снят, экран прежний, признак есть', async () => {
    const { client, end } = await listed(answered());
    const { view } = client.region('main');
    end.answer('completeTask', silence);

    const outcome = await client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      view?.revision ?? 0,
      (shown) => shown.data,
    );

    expect(outcome.kind).toBe('refused');
    expect(client.region('main').expected).toBeUndefined();
    expect(client.region('main').view).toEqual(view);
    expect(client.region('main').check).toBe(true);
  });
});

// DISC-UI-109, проба: фоновое перечитывание по сигналу, на которое сервис не
// ответил, снимает живой экран, и сигналы его больше не возвращают.
describe('PageClient — сигнал, а сервис молчит (DISC-UI-109)', () => {
  test('живой экран на месте с прежними данными, следующий сигнал его перечитывает', async () => {
    const { client, end } = await listed(answered());
    const watchId = watchOf(end, LIST_ID);
    end.answer(
      'listTasks',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );

    const data = client.region('main').view?.data;

    await end.deliver(signalOf(watchId, 'e-1'));

    expect(client.region('main').status).toBe('ready');
    expect(client.region('main').view?.data).toEqual(data);
    expect(end.unwatches()).toEqual([]);

    end.answer('listTasks', ok(TASKS));
    await end.deliver(signalOf(watchId, 'e-2'));
    expect(client.region('main').stale).toBeUndefined();
    expect(client.region('main').view?.behind).toBeUndefined();
    expect(end.names()).toEqual(['listTasks', 'listTasks', 'listTasks']);
  });
});

// Правила: исход действия не закрывают ни чтение, ни слова о другом действии;
// чтение, которое не ответило, ничего не забывает.
describe('PageClient — слова о неизвестном исходе не теряются', () => {
  const taken = CoreErrors.REQUEST_CONFLICT.make({
    requestId: 'draft-5',
    reason: 'input',
  });
  const conflicted = err(ErrorDef.serialize(taken));
  const forbidden = err(ErrorDef.serialize(denied));

  test('первое вернулось с input, второе в пути: видны оба', async () => {
    const end = answered()
      .answer('createTask', conflicted)
      .hold('createTask')
      .answer('completeTask', forbidden)
      .hold('completeTask');
    const { client } = await listed(end);
    const first = client.submit('main', 'create', { title: 'Хлеб' });
    const second = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
    await end.flush();
    end.release('createTask');
    await end.flush();
    end.release('completeTask');
    await Promise.all([first, second]);

    expect(client.region('main').note).toBe(
      `${ErrorText.of(denied).summary} ${about(CREATE, FORM_TEXTS.superseded)}`,
    );
    expect(client.region('main').check).toBe(true);
  });

  /** Ключ занят другим входом; перечитывание списка удержано. */
  const takenReading = async () => {
    const end = answered().answer('createTask', conflicted);
    const t = await listed(end);
    end.hold('listTasks');
    const sending = t.client.submit('main', 'create', { title: 'Хлеб' });
    await end.flush();
    return { ...t, sending };
  };

  test('отказ нового действия во время перечитывания после input заметкой о старом не затирается', async () => {
    const { client, end, sending } = await takenReading();
    end.answer('completeTask', forbidden);
    await client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );

    end.release('listTasks');
    await sending;

    expect(client.region('main').note).toBe(DENIED_OTHER);
    expect(client.region('main').check).toBe(true);
  });

  test('выбор во время перечитывания после input сомнения не снимает', async () => {
    const { client, end, sending } = await takenReading();
    await client.local('main', 'toggle', { taskId: TASK_A });

    end.release('listTasks');
    await sending;

    const { note, check, view } = client.region('main');
    expect([note, check]).toEqual([about(CREATE, FORM_TEXTS.superseded), true]);
    expect(view?.state).toEqual({ selected: [TASK_A] });
  });

  // D-UI-249: что «Повторить» сохраняет — по строке на случай.
  describe('«Повторить» после чтения без ответа', () => {
    const silent = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
    const silence = err(ErrorDef.serialize(silent));
    const stale = CoreErrors.VERSION_CONFLICT.make({
      aggregate: 'task',
      uuid: TASK_A,
    });
    const DOUBT = {
      note: about(CREATE, PAGE_NOTES.unconfirmed),
      check: true,
    } as const;
    const marksOf = (client: PageClient, region: PageRegionName = 'main') => {
      const { note, check } = client.region(region);
      return { note, check };
    };
    const NOTHING = { note: undefined, check: undefined };

    /** Задача создавалась, сервис промолчал: заметка с «Проверить». */
    const doubtful = async (codes?: ReturnType<typeof breakable>['codes']) => {
      const end = answered().answer('createTask', silence);
      const t = tab(end, codes);
      await t.client.route('/');
      await t.client.submit('main', 'create', { title: 'Яйца' });
      return t;
    };

    /** Экран снят сменой прав, а чтение по новым правам не ответило. */
    const dropped = async () => {
      const t = await doubtful();
      t.end.answer('listTasks', silence);
      await t.end.deliver({
        kind: 'context',
        context: {
          ...CONTEXT,
          subject: { uuid: SUBJECT_ID, roles: ['admin'] },
        },
      });
      return t;
    };

    test('экран с «Проверить» снят неответившим чтением: «могла записаться», а не «прежде чем повторить»', async () => {
      const { client } = await dropped();

      expect(client.region('main')).toMatchObject({
        status: 'refused',
        failed: true,
        ...DOUBT,
      });
    });

    test('то же — когда экран снят перечитыванием по новым правам', async () => {
      const { client, end } = await doubtful();
      end.answer('listTasks', silence);

      await end.deliver({
        kind: 'context',
        context: {
          ...CONTEXT,
          subject: { uuid: SUBJECT_ID, roles: ['admin'] },
        },
      });

      expect(client.region('main').status).toBe('refused');
      expect(marksOf(client)).toEqual(DOUBT);
    });

    test.each([
      { name: 'экран прочитан', read: ok(TASKS), status: 'ready' },
      { name: 'снова отказ', read: silence, status: 'refused' },
    ] as const)(
      'с «Проверить» → повтор, $name: сомнение и кнопка на месте',
      async ({ read, status }) => {
        const { client, end } = await dropped();
        end.answer('listTasks', read);

        await client.retry('main');

        expect(client.region('main')).toMatchObject({ status, ...DOUBT });
      },
    );

    test.each([
      { name: 'экран прочитан', read: ok(TASKS), status: 'ready' },
      { name: 'снова отказ', read: silence, status: 'refused' },
    ] as const)(
      '«показать не удалось» → повтор, $name: «Готово»',
      async ({ read, status }) => {
        const { client, end } = await listed(answered());
        await client.submit('main', 'open', { taskId: TASK_B });
        end.answer('listTasks', silence);
        await client.submit('side', 'assign', { assigneeId: testUuid(2) });
        end.answer('listTasks', read);

        await client.retry('side');

        expect(client.region('side').status).toBe(status);
        expect(marksOf(client, 'side')).toEqual({
          note: about('Назначить', 'Готово'),
          check: undefined,
        });
      },
    );

    test('«показать не удалось» переживает обрыв и новое чтение без ответа', async () => {
      const { client, end } = await listed(answered());
      await client.submit('main', 'open', { taskId: TASK_B });
      end.answer('listTasks', silence);
      await client.submit('side', 'assign', { assigneeId: testUuid(2) });

      end.drop();
      await client.attach(nextEnd().answer('listTasks', silence));

      expect(client.region('side')).toMatchObject({
        status: 'refused',
        note: about('Назначить', PAGE_NOTES.unread),
      });
    });

    test('своя заметка отказавшего экрана после повтора остаётся', async () => {
      const end = answered().answer('createTask', forbidden);
      const { client } = await listed(end);
      await client.submit('main', 'create', { title: 'Яйца' });
      end.answer('listTasks', silence);
      await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));
      end.answer('listTasks', ok(TASKS));

      await client.retry('main');

      expect(client.region('main')).toMatchObject({
        status: 'ready',
        note: ErrorText.of(denied).summary,
      });
    });

    test('экран не открылся: после повтора заметки нет — там стоял текст сбоя', async () => {
      const { codes, broken } = breakable();
      const { client } = tab(answered(), codes);
      broken.add('taskList');
      await expect(client.route('/')).rejects.toThrow('не загрузился');
      broken.clear();

      await client.retry('main');

      expect(client.region('main').status).toBe('ready');
      expect(marksOf(client)).toEqual(NOTHING);
    });

    test('повтор, а код не приехал: сомнение ждёт следующего повтора', async () => {
      const { codes, broken } = breakable();
      const { client, end } = await doubtful(codes);
      end.answer('listTasks', silence);
      await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));
      broken.add('taskList');
      await expect(client.retry('main')).rejects.toThrow('не загрузился');
      expect(client.region('main')).toMatchObject({
        status: 'empty',
        failed: true,
      });
      broken.clear();
      end.answer('listTasks', ok(TASKS));

      await client.retry('main');

      expect(client.region('main').status).toBe('ready');
      expect(marksOf(client)).toEqual(DOUBT);
    });

    test('повтор без связи: кнопки нет, после соединения — «могла записаться» и «Проверить»', async () => {
      const { client, end } = await dropped();
      end.drop();

      const retrying = client.retry('main');
      expect(client.region('main').status).toBe('loading');
      expect(client.region('main').check).toBeUndefined();
      // Другие роли на новом соединении — другой человек: роли те же.
      await client.attach(
        nextEnd({
          ...CONTEXT,
          subject: { uuid: SUBJECT_ID, roles: ['admin'] },
        }),
      );
      await retrying;

      expect(marksOf(client)).toEqual(DOUBT);
    });

    test.each([
      {
        name: 'прерванное обрывом действие',
        answer: ok(TASKS),
        words: DOUBT,
        arrived: false,
      },
      {
        name: 'input перед обрывом',
        answer: conflicted,
        words: {
          note: about(CREATE, FORM_TEXTS.superseded),
          check: true,
        },
        arrived: true,
      },
      {
        name: 'конфликт версий перед обрывом',
        answer: err(ErrorDef.serialize(stale)),
        words: { note: PAGE_NOTES.unsaved, check: undefined },
        arrived: true,
      },
    ])(
      'обещанное при обрыве ($name): чтение не ответило — слова стоят, и после повтора тоже',
      async ({ answer, words, arrived }) => {
        const end = answered().answer('createTask', answer).hold('createTask');
        const { client } = await listed(end);
        const sending = client.submit('main', 'create', { title: 'Яйца' });
        await end.flush();
        if (arrived) end.release('createTask');
        end.drop();
        await sending;
        const next = nextEnd().answer('listTasks', silence);

        await client.attach(next);

        expect(client.region('main').status).toBe('refused');
        expect(marksOf(client)).toEqual(words);
        next.answer('listTasks', ok(TASKS));
        await client.retry('main');
        expect(client.region('main').status).toBe('ready');
        expect(marksOf(client)).toEqual(words);
      },
    );

    test('восстановление не удалось — код не приехал: сомнение строкой', async () => {
      const { codes, broken } = breakable();
      const { client } = await doubtful(codes);
      broken.add('taskList');

      await client.attach(nextEnd());

      expect(client.region('main').status).toBe('empty');
      expect(marksOf(client)).not.toEqual(DOUBT);
      expect(rowsSaid(client)).toEqual([PAGE_NOTES.unconfirmed]);
    });

    test('чтение по новой связи отказало определённо — это ответ, без сомнения', async () => {
      const { client, end } = await doubtful();
      end.drop();

      await client.attach(nextEnd().answer('listTasks', forbidden));

      expect(client.region('main').status).toBe('refused');
      expect(marksOf(client)).toEqual(NOTHING);
    });
  });

  test('«Проверить», пока область перечитывается по новым правам, её чтения не отбирает', async () => {
    const end = answered().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    const { client } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    end.answer('listTasks', forbidden).hold('listTasks');
    const applying = end.deliver({
      kind: 'context',
      context: { ...CONTEXT, subject: { uuid: SUBJECT_ID, roles: ['admin'] } },
    });
    await end.flush();
    end.answer('listTasks', ok(TASKS));

    const checking = client.check('main');
    await end.flush();
    end.release('listTasks');
    await Promise.all([applying, checking]);

    expect(client.region('main').status).toBe('refused');
    expect(end.names().filter((name) => name === 'listTasks')).toHaveLength(2);
  });

  test('экран всё меняется, а срок проверки вышел: прежний экран с выбором и «Проверить не удалось»', async () => {
    const end = answered().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    const { client, clock } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    await client.local('main', 'toggle', { taskId: TASK_A });
    clock.advance(RENEW_WAIT_MS);

    end.release('listTasks');
    await checking;

    const { view, note, check, refreshing } = client.region('main');
    expect(view?.state).toEqual({ selected: [TASK_A] });
    expect([note, check, refreshing]).toEqual([
      about(
        CREATE,
        `Проверить не удалось. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`,
      ),
      true,
      false,
    ]);
  });

  test('вопрос, заданный во время «Проверить», не пропадает: прочитанное отброшено', async () => {
    const end = answered().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'create', { title: 'Яйца' });
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    const asked = await client.submit('main', 'completeSelected', {});

    end.release('listTasks');
    await checking;

    expect(asked.kind).toBe('confirm');
    expect(client.region('main').confirm).toBeDefined();
    expect(client.region('main').refreshing).toBe(false);
  });

  test('обрыв между удачным действием и перечитыванием — «Готово»', async () => {
    const end = answered().answer('completeTask', ok({}));
    const { client } = await listed(end);
    end.hold('listTasks');
    const sending = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
    await end.flush();

    end.drop();

    expect(await sending).toMatchObject({ kind: 'stayed' });
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: 'offline',
    });
    expect(client.region('main').note).toBe(about(COMPLETE, PAGE_NOTES.done));
  });

  test('выбор, вставший за перечитыванием, ложится на прочитанный проверкой экран, а не пишет «Экран закрыт»', async () => {
    const end = answered().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    const { client } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    const choosing = client.local('main', 'toggle', { taskId: TASK_A });
    await end.flush();

    // Проверка прочитана раньше, чем перечитывание, за которым стоит выбор.
    end.releaseFirst('listTasks');
    await checking;
    end.release('listTasks');
    const outcome = await choosing;

    expect(outcome).toEqual({ kind: 'changed' });
    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    expect(client.region('main').note).toBe(about(CREATE, PAGE_NOTES.checked));
  });

  test('выбор, переживший свой экран, на другом «Экран закрыт» не пишет', async () => {
    const end = answered();
    const { client } = await listed(end);
    end.hold('listTasks');
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    const choosing = client.local('main', 'toggle', { taskId: TASK_A });

    await client.route('/assigned');
    end.release('listTasks');

    expect(await choosing).toEqual({ kind: 'unavailable', reason: 'closed' });
    expect(client.region('main').note).toBeUndefined();
    expect(client.region('main').address?.screen).toBe(ASSIGNED.screen);
  });
});

// Область говорит, чем кончилось каждое действие: слова одного события не
// снимают сказанного о другом (D-UI-241, D-UI-248, D-UI-249).
describe('PageClient — слова области: события не затирают друг друга', () => {
  const silent = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
  const silence = err(ErrorDef.serialize(silent));
  const forbidden = err(ErrorDef.serialize(denied));
  const outdated = err(
    ErrorDef.serialize(
      CoreErrors.VERSION_CONFLICT.make({ aggregate: 'task', uuid: TASK_A }),
    ),
  );
  const taken = err(
    ErrorDef.serialize(
      CoreErrors.REQUEST_CONFLICT.make({
        requestId: 'draft-5',
        reason: 'input',
      }),
    ),
  );
  const DENIED = ErrorText.of(denied).summary;
  const UNSURE = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;
  const SAID = `${ErrorText.of(silent).summary}. ${UNSURE}`;
  const EARLIER = about(CREATE, UNSURE);
  const UNSAVED = 'Не записано: данные изменились';
  const DONE = 'Готово';
  const said = (client: PageClient, region: PageRegionName = 'main') => {
    const { note, check } = client.region(region);
    return { note, check };
  };
  const words = (note: string | undefined, check?: true) => ({ note, check });

  const create = (client: PageClient, title = 'Хлеб') =>
    client.submit('main', 'create', { title });
  const complete = (client: PageClient) =>
    client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
  const toggle = (client: PageClient) =>
    client.local('main', 'toggle', { taskId: TASK_A });
  const signal = (end: StubEnd) =>
    end.deliver(signalOf(watchOf(end, LIST_ID), 'e-1'));

  /** «Создать» отвечает `answer`; список открыт. */
  const creating = async (answer: Answer) =>
    listed(answered().answer('createTask', answer));

  describe('1: выбор и второе действие, начатые до ответа на первое', () => {
    /** «Создать» в пути, отметка и «Выполнить» — в очереди за ним. */
    const queued = async (first: Answer, second: Answer) => {
      const end = answered()
        .answer('createTask', first)
        .hold('createTask')
        .answer('completeTask', second);
      const { client } = await listed(end);
      const work = [create(client), toggle(client), complete(client)];
      await end.flush();
      end.release('createTask');
      await Promise.all(work);
      return client;
    };

    test('сомнение о первом остаётся: второе удалось', async () => {
      expect(said(await queued(silence, ok({})))).toEqual(words(EARLIER, true));
    });

    test('сомнение и отказ второго — вместе', async () => {
      expect(said(await queued(silence, forbidden))).toEqual(
        words(`${DENIED} ${EARLIER}`, true),
      );
    });

    test('отказ первого остаётся: второе удалось', async () => {
      expect(said(await queued(forbidden, ok({})))).toEqual(words(DENIED));
    });

    test('оба могли записаться — слова одни, кнопка есть', async () => {
      expect(said(await queued(silence, silence))).toEqual(
        words(`«${CREATE}», «${COMPLETE}». ${UNSURE}`, true),
      );
    });

    test('вопрос второго отказа первого не снимает', async () => {
      const end = answered().answer('createTask', forbidden).hold('createTask');
      const { client } = await listed(end);
      await toggle(client);
      const work = [
        create(client),
        client.submit('main', 'completeSelected', {}),
      ];
      await end.flush();
      end.release('createTask');
      await Promise.all(work);

      expect(client.region('main').confirm).toBeDefined();
      expect(said(client)).toEqual(words(DENIED));
    });

    test('следующее нажатие увиденный отказ снимает', async () => {
      const client = await queued(forbidden, ok({}));

      await toggle(client);

      expect(said(client)).toEqual(words(undefined));
    });
  });

  describe('2: выполнено, а экран не прочитан; в очереди — ещё одно', () => {
    const unread = async (next: (client: PageClient) => Promise<unknown>) => {
      const end = answered()
        .answer('completeTask', ok({}))
        .hold('completeTask');
      const { client } = await listed(end);
      const work = [complete(client), next(client)];
      await end.flush();
      end.answer('listTasks', silence);
      end.release('completeTask');
      await Promise.all(work);
      expect(client.region('main').status).toBe('refused');
      return client;
    };

    test('выбор: «Готово» остаётся', async () => {
      expect(said(await unread(toggle))).toEqual(
        words(about(COMPLETE, PAGE_NOTES.unread)),
      );
    });

    test('второе действие: видно, что первое выполнено, а оно — нет', async () => {
      expect(said(await unread((client) => create(client)))).toEqual(
        words(
          `${about(COMPLETE, PAGE_NOTES.unread)}. ${about(CREATE, 'Не выполнено')}`,
        ),
      );
    });

    test('сигнал, чтение не ответило: сомнение и «Проверить» выбором не стёрты', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('listTasks', silence).hold('listTasks');
      const reading = signal(end);
      await end.flush();
      const choosing = toggle(client);
      end.release('listTasks');
      await Promise.all([reading, choosing]);

      expect(client.region('main').status).toBe('ready');
      expect(said(client)).toMatchObject({ check: true });
      expect(said(client).note).toContain(FORM_TEXTS.unsure);
    });
  });

  test('3: отметка, поставленная на новом экране, старой не снимается', async () => {
    const { client, end } = await creating(silence);
    await create(client);
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-1'));
    await end.flush();
    const old = toggle(client);
    end.releaseFirst('listTasks');
    await checking;
    await toggle(client);

    end.release('listTasks');
    await old;

    expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
  });

  describe('4: срок чтения вышел, а за это время пришёл отказ', () => {
    test.each([
      { name: 'после «Проверить»', first: silence },
      { name: 'после input', first: taken },
    ])('$name: отказ на месте', async ({ first }) => {
      const { client, end, clock } = await creating(first);
      end.answer('completeTask', forbidden);
      let reading: Promise<unknown>;
      if (first === silence) {
        await create(client);
        end.hold('listTasks');
        reading = client.check('main');
      } else {
        end.hold('listTasks');
        reading = create(client);
      }
      await end.flush();
      await toggle(client);
      await complete(client);
      clock.advance(RENEW_WAIT_MS);
      end.release('listTasks');
      await reading;

      expect(said(client)).toEqual(
        words(
          `${DENIED} ${about(CREATE, `${PAGE_NOTES.unchecked}. ${UNSURE}`)}`,
          true,
        ),
      );
    });
  });

  describe('5: обрыв', () => {
    test('экран снят → «Повторить» → обрыв, код не приехал: сомнение есть', async () => {
      const codes = exampleCodes({}, ExamplePagesUiAppDef);
      const end = answered().answer('createTask', silence);
      const { client } = tab(end, codes);
      await client.route('/');
      await create(client);
      end.answer('listTasks', silence);
      await signal(end);
      const code = Promise.withResolvers<never>();
      codes.screen = () => code.promise;
      const retrying = client.retry('main');
      end.drop();
      code.reject(new Error('код не загрузился'));
      await expect(retrying).rejects.toThrow('не загрузился');

      expect(client.region('main').status).toBe('empty');
      expect(said(client).check).toBeUndefined();
      expect(rowsSaid(client)).toEqual([PAGE_NOTES.unconfirmed]);

      await client.attach(nextEnd());
      expect(rowsSaid(client)).toEqual([PAGE_NOTES.unconfirmed]);
    });

    test('обрыв, пока грузится код цели: «выполнено» видно', async () => {
      const { client, end, code, registered } = await rewriting();
      code.leaves = true;
      end.answer('createTask', ok({ taskId: TASK_A }));
      const loading = Promise.withResolvers<void>();
      registered.loading = loading.promise;
      const sending = client.submit('main', 'register', { title: 'Хлеб' });
      await end.flush();
      expect(said(client, 'side')).toEqual(words(undefined));

      end.drop();

      expect(said(client, 'side')).toEqual(words(about(REGISTER, DONE)));
      loading.resolve();
      await sending;
    });

    test('обрыв следом за ответом: переход без связи говорит «выполнено»', async () => {
      const { client, end, code, registered } = await rewriting();
      code.leaves = true;
      end.answer('createTask', ok({ taskId: TASK_A })).hold('createTask');
      const loading = Promise.withResolvers<void>();
      registered.loading = loading.promise;
      const sending = client.submit('main', 'register', { title: 'Хлеб' });
      await end.flush();

      end.release('createTask');
      end.drop();
      await end.flush();

      expect(client.region('side').status).toBe('loading');
      expect(said(client, 'side')).toEqual(words(about(REGISTER, DONE)));
      // Экран открыт и прочитан по новой связи — говорить уже не о чем.
      loading.resolve();
      await client.attach(nextEnd());
      await sending;

      expect(client.region('side').status).toBe('ready');
      expect(said(client, 'side')).toEqual(words(undefined));
    });

    /** «Выполнить» удалось, обрыв посреди чтения после него. */
    const cut = async () => {
      const end = answered().answer('completeTask', ok({}));
      const { client } = await listed(end);
      end.hold('listTasks');
      const sending = complete(client);
      await end.flush();
      end.drop();
      await sending;
      return client;
    };

    test('выполнено: видно без связи и после неё', async () => {
      const client = await cut();
      expect(client.region('main').stale).toBe('offline');
      expect(said(client)).toEqual(words(about(COMPLETE, DONE)));

      await client.attach(nextEnd());

      expect(client.region('main').status).toBe('ready');
      expect(said(client)).toEqual(words(about(COMPLETE, DONE)));
    });

    test('выполнено: экран не прочитан, потом «Повторить»', async () => {
      const client = await cut();
      const next = nextEnd().answer('listTasks', silence);
      await client.attach(next);
      expect(said(client)).toEqual(words(about(COMPLETE, PAGE_NOTES.unread)));
      next.answer('listTasks', ok(TASKS));

      await client.retry('main');

      expect(client.region('main').status).toBe('ready');
      expect(said(client)).toEqual(words(about(COMPLETE, DONE)));
    });
  });

  describe('6: конфликт версий', () => {
    /** Конфликт первого; второе ушло, пока читается; ответ второго — `second`. */
    const during = async (second: Answer) => {
      const t = await creating(outdated);
      const { client, end } = t;
      end.answer('completeTask', second).hold('listTasks');
      const first = create(client);
      await end.flush();
      return { ...t, first };
    };

    test('второе в пути дольше чтения: его сомнение видно рядом', async () => {
      const { client, end, first } = await during(silence);
      end.hold('completeTask');
      const next = complete(client);
      await end.flush();
      end.release('listTasks');
      await first;
      end.release('completeTask');
      await next;

      expect(said(client)).toEqual(
        words(
          `${FORM_TEXTS.conflict}. ${about(COMPLETE, `${ErrorText.of(silent).summary}. ${UNSURE}`)}`,
          true,
        ),
      );
    });

    test('отказ, показанный во время чтения, не затёрт', async () => {
      const { client, end, first } = await during(forbidden);
      await complete(client);
      expect(said(client).note).toContain(DENIED);
      end.release('listTasks');
      await first;

      expect(said(client).note).toContain(DENIED);
      expect(said(client).note).toContain(FORM_TEXTS.conflict);
    });

    test('выбор во время чтения цел', async () => {
      const { client, end, first } = await during(ok({}));
      await toggle(client);
      end.release('listTasks');
      await first;

      expect(client.region('main').view?.state).toEqual({ selected: [TASK_A] });
    });

    test('обрыв: и «не записано», и сомнение второго', async () => {
      const { client, end, first } = await during(silence);
      end.hold('completeTask');
      const next = complete(client);
      await end.flush();
      end.drop();
      await Promise.all([first, next]);
      expect(said(client).note).toContain(PAGE_NOTES.conflictOffline);
      expect(said(client).note).toContain(
        about(COMPLETE, PAGE_NOTES.interruptedAct),
      );

      await client.attach(nextEnd());

      expect(said(client).note).toContain(FORM_TEXTS.conflict);
      expect(said(client).note).toContain(PAGE_NOTES.unconfirmed);
      expect(said(client).check).toBe(true);
    });

    test.each([
      { name: 'сервис молчит', read: silence },
      { name: 'нет доступа', read: forbidden },
    ])(
      'К1: $name — «Не записано», и после «Повторить» тоже',
      async ({ read }) => {
        const { client, end } = await creating(outdated);
        end.answer('listTasks', read);
        await create(client);
        expect(client.region('main').status).toBe('refused');
        expect(said(client)).toEqual(words(UNSAVED));
        end.answer('listTasks', ok(TASKS));

        await client.retry('main');

        expect(client.region('main').status).toBe('ready');
        expect(said(client)).toEqual(words(UNSAVED));
      },
    );
  });

  describe('7: показанный отказ и обрыв', () => {
    test('отказ остаётся и после соединения', async () => {
      const { client, end } = await creating(forbidden);
      await create(client);
      end.drop();
      await client.attach(nextEnd());

      expect(client.region('main').status).toBe('ready');
      expect(said(client)).toEqual(words(DENIED));
    });

    test('отказанный экран и молчащее соединение — слова на месте', async () => {
      const { client, end } = await creating(forbidden);
      await create(client);
      end.answer('listTasks', silence);
      await signal(end);
      end.drop();
      await client.attach(nextEnd().answer('listTasks', silence));

      expect(client.region('main').status).toBe('refused');
      expect(said(client)).toEqual(words(DENIED));
    });
  });

  describe('9: действие увело на экран, который не прочитался', () => {
    test('«выполнено» видно, после «Повторить» тоже', async () => {
      const { client, end, code, registered } = await rewriting();
      end.answer('createTask', ok({ taskId: TASK_A }));
      code.leaves = true;
      registered.readable = false;
      const outcome = await client.submit('main', 'register', {
        title: 'Хлеб',
      });
      expect(outcome.kind).toBe('moved');
      expect(client.region('side').status).toBe('refused');
      expect(said(client, 'side')).toEqual(
        words(about(REGISTER, PAGE_NOTES.unread)),
      );
      registered.readable = true;

      await client.retry('side');

      expect(said(client, 'side')).toEqual(words(about(REGISTER, DONE)));
    });

    test('прочитался — слов нет', async () => {
      const { client, end, code } = await rewriting();
      end.answer('createTask', ok({ taskId: TASK_A }));
      code.leaves = true;
      await client.submit('main', 'register', { title: 'Хлеб' });

      expect(said(client, 'side')).toEqual(words(undefined));
    });
  });

  describe('границы: что не должно меняться', () => {
    /** Второе нажатие «Проверить», пока идёт чтение, и ответ на это чтение. */
    const checking = async () => {
      const t = await creating(silence);
      await create(t.client);
      t.end.hold('listTasks');
      const done = t.client.check('main');
      await t.end.flush();
      return { ...t, done };
    };
    const reads = (end: StubEnd) =>
      end.names().filter((name) => name === 'listTasks').length;

    test('то же действие удалось — сомнения нет', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('createTask', ok({ taskId: TASK_A }));

      await create(client);

      expect(said(client)).toEqual(words('Задача создана'));
    });

    test('то же действие удалось, экран на месте — сомнения нет', async () => {
      const { client, end } = await listed(
        answered().answer('completeTask', silence),
      );
      await complete(client);
      expect(client.region('main').check).toBe(true);
      end.answer('completeTask', ok({}));

      await complete(client);

      expect(said(client)).toEqual(words(undefined));
    });

    test('повтор ответил «уже выполнено» — сомнения нет', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      const executed = CoreErrors.REQUEST_CONFLICT.make({
        requestId: 'draft-5',
        reason: 'executed',
      });
      end.answer('createTask', err(ErrorDef.serialize(executed)));

      await create(client);

      expect(said(client)).toEqual(words(ErrorText.of(executed).summary));
    });

    test('повтор увёл в соседнюю область — сомнения в этой нет', async () => {
      const { client, end, code } = await rewriting();
      const register = () =>
        client.submit('main', 'register', { title: 'Хлеб' });
      end.answer('createTask', silence);
      await register();
      expect(client.region('main').check).toBe(true);
      end.answer('createTask', ok({ taskId: TASK_A }));
      code.leaves = true;

      await register();

      expect(said(client)).toEqual(words(undefined));
    });

    test('«Проверить» снимает увиденный отказ, и когда чтение не ответило', async () => {
      const { client, end } = await creating(silence);
      end.answer('completeTask', forbidden);
      await create(client);
      await complete(client);
      expect(said(client).note).toBe(`${DENIED} ${EARLIER}`);
      end.answer('listTasks', silence);

      await client.check('main');

      expect(said(client).note).toStartWith(
        about(CREATE, 'Проверить не удалось: '),
      );
      expect(said(client).check).toBe(true);
    });

    test('выбор во время «Проверить», а доступа больше нет — отказ на месте экрана', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('listTasks', forbidden).hold('listTasks');
      const done = client.check('main');
      await end.flush();
      await toggle(client);
      const before = reads(end);
      end.release('listTasks');
      await done;

      expect(client.region('main').status).toBe('refused');
      expect(reads(end)).toBe(before);
    });

    test('ушёл с экрана во время «Проверить» — новый экран лишний раз не читается', async () => {
      const { client, end, done } = await checking();
      await toggle(client);
      const leaving = client.route('/');
      await end.flush();
      const before = reads(end);
      end.release('listTasks');
      await Promise.all([done, leaving]);
      await end.flush();

      expect(reads(end)).toBe(before);
    });

    test('сомнение, возникшее во время чтения, отказом этого чтения не закрыто', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('listTasks', forbidden).hold('listTasks');
      const done = client.check('main');
      await end.flush();
      end.answer('completeTask', silence);
      await complete(client);
      end.release('listTasks');
      await done;

      expect(client.region('main').status).toBe('refused');
      expect(client.region('main').check).toBe(true);
    });

    test('экран читается по сигналу — «Проверить» второго чтения не начинает', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.hold('listTasks');
      const reading = signal(end);
      await end.flush();
      const before = reads(end);

      await client.check('main');

      expect(reads(end)).toBe(before);
      end.release('listTasks');
      await reading;
    });

    test('обрыв посреди чтения по сигналу — замечания на месте', async () => {
      const { client, end } = await listed(answered());
      await create(client, '');
      const { issues } = client.region('main');
      expect(issues).not.toEqual([]);
      end.hold('listTasks');
      signal(end);
      await end.flush();

      end.drop();
      await end.flush();

      expect(client.region('main').issues).toEqual(issues);
    });

    test('неначатое нажатие без связи не остаётся рядом с исходом', async () => {
      const { client, end } = await creating(silence);
      end.hold('createTask');
      const sending = create(client);
      await end.flush();
      end.drop();
      await complete(client);
      await sending;

      expect(said(client).note).toBe(about(CREATE, PAGE_NOTES.interruptedAct));
    });

    /** Смена прав, чтение по новым ждёт начатые действия весь срок. */
    const renewing = async (t: Awaited<ReturnType<typeof listed>>) => {
      t.end.emit({ kind: 'context', context: CONTEXT });
      await t.end.flush();
      t.clock.advance(RENEW_WAIT_MS);
      await t.end.flush();
    };

    test('экран прочитан, не дождавшись действия: исход доходит и сменяет «виден позже»', async () => {
      const t = await listed(answered().answer('completeTask', ok({})));
      const { client, end } = t;
      end.hold('completeTask');
      const sending = complete(client);
      await end.flush();
      await renewing(t);
      expect(said(client)).toEqual(words(PAGE_NOTES.pending));

      end.release('completeTask');
      await sending;

      expect(said(client)).toEqual(words(about(COMPLETE, DONE)));
    });

    test('действие ждало чтения, а экран перечитан заново — «Не записано», не «Экран закрыт»', async () => {
      const t = await listed(answered().answer('completeTask', ok({})));
      const { client, end } = t;
      end.hold('listTasks');
      const reading = signal(end);
      await end.flush();
      const sending = complete(client);
      await renewing(t);
      end.releaseLast('listTasks');
      await end.flush();
      end.release('listTasks');
      await Promise.all([reading, sending]);

      expect(end.names()).not.toContain('completeTask');
      expect(client.region('main')).toMatchObject({
        note: about(COMPLETE, PAGE_NOTES.unsavedFresh),
        stale: 'revision',
      });
    });

    test('перечитанный экран — отказ: «Не выполнено», а не «Экран обновлён»', async () => {
      const t = await listed(answered().answer('completeTask', ok({})));
      const { client, end } = t;
      end.hold('listTasks');
      const reading = signal(end);
      await end.flush();
      const sending = complete(client);
      // Ответ заглушка берёт в миг вызова: это — чтение нового экземпляра.
      end.answer('listTasks', err(ErrorDef.serialize(denied)));
      await renewing(t);
      end.releaseLast('listTasks');
      await end.flush();
      end.release('listTasks');
      await Promise.all([reading, sending]);

      expect(end.names()).not.toContain('completeTask');
      expect(client.region('main').status).toBe('refused');
      expect(client.region('main').note).toBe(
        about(COMPLETE, PAGE_NOTES.skipped),
      );
    });
  });

  describe('«Проверить» и чтения (ревью черновика: Р1–Р3)', () => {
    const reads = (end: StubEnd) =>
      end.names().filter((name) => name === 'listTasks').length;

    test('Р1: вопрос, заданный до «Проверить», чтению не мешает и снимается', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      await toggle(client);
      await client.submit('main', 'completeSelected', {});
      expect(client.region('main').confirm).toBeDefined();
      const before = reads(end);

      await client.check('main');

      expect(reads(end)).toBe(before + 1);
      expect(client.region('main').confirm).toBeUndefined();
      expect(said(client)).toEqual(
        words(about(CREATE, PAGE_NOTES.checked), true),
      );
    });

    test('Р2: чтение после конфликта вытеснено, а новое не показано — «не записано» сказано', async () => {
      const { client, end } = await creating(outdated);
      end.answer('completeTask', taken).hold('listTasks');
      const first = create(client);
      await end.flush();
      const second = complete(client);
      await end.flush();
      end.release('listTasks');
      await Promise.all([first, second]);

      expect(said(client).note).toContain(UNSAVED);
      expect(said(client).note).toContain(FORM_TEXTS.superseded);
    });

    test('Р2: удача без заметки, чтение прервано следующим действием — «показать не удалось» нет', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('completeTask', ok({})).hold('listTasks');
      const checking = client.check('main');
      await end.flush();
      const next = complete(client);
      await end.flush();
      end.release('listTasks');
      await Promise.all([checking, next]);

      expect(said(client).note).not.toContain(PAGE_NOTES.unread);
    });

    test('Р3: два сомнения и чтение без ответа — «Проверить не удалось» один раз', async () => {
      const { client, end } = await creating(silence);
      await create(client);
      end.answer('createTask', taken);
      await create(client, 'Соль');
      expect(said(client)).toEqual(
        words(about(CREATE, FORM_TEXTS.superseded), true),
      );
      end.answer('listTasks', silence);

      await client.check('main');

      expect(said(client)).toEqual(
        words(
          `«${CREATE}». ${PAGE_NOTES.unchecked}: ${ErrorText.of(silent).summary.replace(/\.$/, '')}. ${FORM_TEXTS.superseded}`,
          true,
        ),
      );
    });
  });

  describe('поздний переход не сменяет начатого после нажатия (Р4, находка 10)', () => {
    const REWRITE = { screen: 'rewriteUi/forms/rewrite', params: {} };
    const REGISTERED = { screen: 'rewriteUi/forms/registered', params: {} };
    const inMain: PagePlacement = {
      screen: RegisteredScreenDef,
      region: 'main',
    };
    const inSide: PagePlacement = {
      screen: RegisteredScreenDef,
      region: 'side',
    };

    /** Новые права: чтение не дождалось действия, экземпляры областей новые. */
    const renewed = async (end: StubEnd, clock: ManualPageClock) => {
      end.emit({ kind: 'context', context: CONTEXT });
      await end.flush();
      clock.advance(RENEW_WAIT_MS);
      await end.flush();
    };

    const rewrite = (client: PageClient, region: PageRegionName) =>
      client.submit(region, 'rewrite', { title: 'Соль' });

    /**
     * «Зарегистрировать» из `from` в пути; цель — экран регистрации по
     * `placements`.
     */
    const registering = async (
      placements: readonly PagePlacement[],
      from: PageRegionName = 'main',
    ) => {
      const t = await rewriting([
        { screen: RewriteScreenDef, region: from },
        ...placements,
      ]);
      if (from !== 'main') await t.client.openLink(REWRITE);
      t.code.leaves = true;
      t.end.answer('createTask', ok({ taskId: TASK_A })).hold('createTask');
      const sending = t.client.submit(from, 'register', { title: 'Хлеб' });
      await t.end.flush();
      const answer = async () => {
        t.end.release('createTask');
        await sending;
      };
      return { ...t, answer };
    };

    const screenIn = (client: PageClient, region: PageRegionName) =>
      client.region(region).address?.screen;

    test('в ту же область: на ней нажато другое — экран на месте, «выполнено» видно', async () => {
      const { client, end, clock, answer } = await registering([inMain]);
      await renewed(end, clock);
      await rewrite(client, 'main');

      await answer();

      expect(screenIn(client, 'main')).toBe(REWRITE.screen);
      expect(client.region('main').confirm).toBeDefined();
      expect(said(client)).toEqual(words(about(REGISTER, DONE)));
    });

    test.each([
      {
        name: 'открыта',
        act: (client: PageClient) => client.openLink(REGISTERED),
        left: REGISTERED.screen,
      },
      {
        name: 'закрыта',
        act: async (client: PageClient) => {
          await client.openLink(REGISTERED);
          client.close('side');
        },
        left: undefined,
      },
    ])('в другую: цель $name после нажатия — не тронута', async (row) => {
      const { client, answer } = await registering([inSide]);
      await row.act(client);
      const side = journal(client, 'side');

      await answer();

      expect(side).toHaveLength(1);
      expect(screenIn(client, 'side')).toBe(row.left);
      expect(screenIn(client, 'main')).toBe(REWRITE.screen);
      expect(said(client)).toEqual(words(about(REGISTER, DONE)));
    });

    test('из side в main: в main нажато другое — main цел, слова у side', async () => {
      const { client, answer } = await registering([inMain], 'side');
      await rewrite(client, 'main');

      await answer();

      expect(screenIn(client, 'main')).toBe(REWRITE.screen);
      expect(client.region('main').confirm).toBeDefined();
      expect(screenIn(client, 'side')).toBe(REWRITE.screen);
      expect(said(client, 'side')).toEqual(words(about(REGISTER, DONE)));
    });

    test('из окна в main, открытую после нажатия: окно не закрыто', async () => {
      const { client, answer } = await registering([inMain], 'modal');
      await client.route('/forms/rewrite');

      await answer();

      expect(screenIn(client, 'main')).toBe(REWRITE.screen);
      expect(said(client, 'modal')).toEqual(words(about(REGISTER, DONE)));
    });

    test('в другую: цель не трогали — переход прежний, окно закрыто', async () => {
      const { client, answer } = await registering([inMain], 'modal');

      await answer();

      expect(screenIn(client, 'main')).toBe(REGISTERED.screen);
      expect(client.region('modal').status).toBe('empty');
    });

    test('в другую: нажато в области действия — цель открыта, область не закрыта', async () => {
      const { client, end, clock, answer } = await registering(
        [inSide],
        'modal',
      );
      await renewed(end, clock);
      await rewrite(client, 'modal');

      await answer();

      expect(screenIn(client, 'side')).toBe(REGISTERED.screen);
      expect(client.region('modal').confirm).toBeDefined();
    });

    test('второе нажатие на том же экземпляре переходу не мешает', async () => {
      const { client, answer } = await registering([inMain]);
      const next = rewrite(client, 'main');

      await answer();
      await next;

      expect(screenIn(client, 'main')).toBe(REGISTERED.screen);
    });

    test('«Повторить» в области действия — тот же экран: поздний переход открывает цель', async () => {
      const { client, answer } = await registering([inMain]);
      await client.retry('main');

      await answer();

      expect(screenIn(client, 'main')).toBe(REGISTERED.screen);
    });

    /** «Создать» в пути: его выход ведёт `main` на вход `start`. */
    const leaving = async () => {
      const t = await listed(
        answered().answer('completeTask', forbidden).hold('createTask'),
      );
      const sending = create(t.client);
      await t.end.flush();
      const answer = async () => {
        t.end.release('createTask');
        await sending;
      };
      return { ...t, answer };
    };

    test('выход: в области нажато другое — экран на месте, слова выхода рядом', async () => {
      const { client, end, clock, answer } = await leaving();
      await renewed(end, clock);
      await complete(client);
      const main = journal(client, 'main');

      await answer();

      expect(statuses(main)).not.toContain('loading');
      expect(said(client)).toEqual(words(`${DENIED} Задача создана`));
    });

    test('выход: выбор на новом экземпляре не считается', async () => {
      const { client, end, clock, answer } = await leaving();
      await renewed(end, clock);
      await toggle(client);
      const main = journal(client, 'main');

      await answer();

      expect(statuses(main)).toContain('loading');
    });

    /** Меню в окне над «Поручения»; «Закрыть» ведёт корень на `start`. */
    const closingMenu = async () => {
      const t = tab(answered(), undefined, [
        { screen: MainMenuScreenDef, region: 'modal' },
      ]);
      await t.client.route('/assigned');
      await t.client.openLink({ screen: MENU_ID, params: {} });
      return t;
    };

    test.each([
      {
        name: 'открыт',
        act: (client: PageClient) => client.route('/assigned'),
      },
      {
        name: 'занят действием',
        act: (client: PageClient) =>
          client.submit('main', 'completeSelected', {}),
      },
    ])(
      'выход из окна с адресом в корне, корень $name после нажатия',
      async (row) => {
        const { client, end } = await closingMenu();
        const closing = client.submit('modal', 'close', {});
        const pressing = row.act(client);

        await Promise.all([closing, pressing]);
        await end.flush();

        expect(screenIn(client, 'main')).toBe(ASSIGNED_ID);
        expect(client.region('modal').status).toBe('empty');
        expect(said(client, 'modal')).toEqual(words('Работа закончена'));
      },
    );

    test('выход из окна: окно открыли заново, пока грузился корень, — не закрыто', async () => {
      const { client, end } = await closingMenu();
      end.hold('listTasks');
      const closing = client.submit('modal', 'close', {});
      await end.flush();
      await client.openLink({ screen: MENU_ID, params: {} });

      end.release('listTasks');
      await closing;

      expect(screenIn(client, 'main')).toBe(LIST_ID);
      expect(screenIn(client, 'modal')).toBe(MENU_ID);
    });

    /** Список корнем, позади есть своя запись, рядом — «Поручения». */
    const returnable = async () => {
      const t = await booted(new MemoryPageHistory('/assigned'));
      await t.client.route(SIDE_ASSIGNED_URL);
      return t;
    };
    const SIDE_ASSIGNED_URL = `/?_side=${encodeURIComponent('/assigned')}`;

    test('«назад» из корня: слой сменили после нажатия — он остаётся', async () => {
      const { client, end } = await returnable();
      const closing = client.submit('main', 'close', {});
      const opening = client.openLink(CARD_LINK);

      await Promise.all([closing, opening]);
      await end.flush();

      expect(screenIn(client, 'side')).toBe(CARD_ID);
      expect(screenIn(client, 'main')).toBe(LIST_ID);
    });

    test('«назад» из корня: слоя не трогали — движение назад', async () => {
      const { client, end, history } = await returnable();

      await client.submit('main', 'close', {});
      await end.flush();

      expect(history.position).toBe(0);
      expect(screenIn(client, 'main')).toBe(ASSIGNED_ID);
    });
  });

  test('Р5: цель не загрузилась — «могло записаться» у прежней области не осталось', async () => {
    const { client, end, code, registered } = await rewriting();
    const register = () => client.submit('main', 'register', { title: 'Хлеб' });
    end.answer('createTask', silence);
    await register();
    expect(client.region('main').check).toBe(true);
    end.answer('createTask', ok({ taskId: TASK_A }));
    code.leaves = true;
    registered.broken = true;

    await expect(register()).rejects.toThrow('не загрузился');

    expect(said(client, 'side')).toEqual(
      words(about(REGISTER, PAGE_NOTES.unread)),
    );
    expect(said(client)).toEqual(words(undefined));
  });

  test('Р6: удача прежней отправки не снимает сомнение об отправленной после неё', async () => {
    const end = answered().answer('completeTask', ok({}));
    const { client, clock } = await listed(end);
    end.hold('completeTask');
    const first = complete(client);
    await end.flush();
    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();
    clock.advance(RENEW_WAIT_MS);
    await end.flush();
    end.answer('completeTask', silence);
    const second = complete(client);
    await end.flush();
    end.releaseLast('completeTask');
    await second;
    expect(client.region('main').check).toBe(true);

    end.release('completeTask');
    await first;

    expect(said(client)).toEqual(
      words(
        `${about(COMPLETE, DONE)}. ${about(COMPLETE, `${ErrorText.of(silent).summary}. ${UNSURE}`)}`,
        true,
      ),
    );
  });

  test('«Проверить» не удалось, потом обрыв: о самой отправке сказано один раз', async () => {
    const end = answered()
      .answer('completeTask', silence)
      .answer('createTask', taken);
    const { client } = await listed(end);
    await complete(client);
    end.answer('listTasks', silence);
    await create(client);
    const before = said(client).note;
    expect(before).toStartWith(about(COMPLETE, 'Проверить не удалось: '));

    end.drop();

    expect(said(client)).toEqual(words(before));
  });

  test('Р4: экран остался — удачный повтор всё равно закрывает сомнение', async () => {
    const { client, end, code, clock } = await rewriting([
      { screen: RegisteredScreenDef, region: 'main' },
    ]);
    const register = () => client.submit('main', 'register', { title: 'Хлеб' });
    end.answer('createTask', silence);
    await register();
    code.leaves = true;
    end.answer('createTask', ok({ taskId: TASK_A })).hold('createTask');
    const sending = register();
    await end.flush();
    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();
    clock.advance(RENEW_WAIT_MS);
    await end.flush();
    await client.submit('main', 'rewrite', { title: 'Соль' });

    end.release('createTask');
    await sending;

    expect(client.region('main').address?.screen).toBe(
      'rewriteUi/forms/rewrite',
    );
    expect(said(client)).toEqual(words(about(REGISTER, DONE)));
  });

  test('«Экран недоступен» пустой области уступает пришедшему исходу', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const end = answered().answer('completeTask', ok({}));
    const { client, clock } = tab(end, codes);
    await client.route('/');
    end.hold('completeTask');
    const sending = complete(client);
    await end.flush();
    codes.screen = () => Promise.reject(new Error('код не загрузился'));
    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();
    clock.advance(RENEW_WAIT_MS);
    await end.flush();
    expect(said(client)).toEqual(words(PAGE_NOTES.failed));

    end.release('completeTask');
    await sending;

    expect(said(client)).toEqual(words(about(COMPLETE, DONE)));
  });

  describe('«Повторить» — тот же экран: исход действия в пути доходит (Н1)', () => {
    test.each([
      { name: 'удалось', answer: ok({}), after: words(about(COMPLETE, DONE)) },
      {
        name: 'без ответа',
        answer: silence,
        after: words(
          about(
            COMPLETE,
            `${ErrorText.of(silent).summary}. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`,
          ),
          true,
        ),
      },
    ])('действие $name', async (row) => {
      const t = await listed(answered().answer('completeTask', row.answer));
      const { client, end, clock } = t;
      end.hold('completeTask');
      const sending = complete(client);
      await end.flush();
      end.answer('listTasks', silence);
      end.emit({ kind: 'context', context: CONTEXT });
      await end.flush();
      clock.advance(RENEW_WAIT_MS);
      await end.flush();
      expect(client.region('main').status).toBe('refused');
      end.answer('listTasks', ok(TASKS));

      await client.retry('main');
      end.release('completeTask');
      await sending;

      expect(said(client)).toEqual(row.after);
    });
  });

  test('экрана нет — сомнение строкой, «Повторить» возвращает его в область', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const end = answered().answer('createTask', silence);
    const { client } = tab(end, codes);
    await client.route('/');
    await create(client);
    end.answer('listTasks', silence);
    await signal(end);
    const screen = codes.screen;
    codes.screen = () => Promise.reject(new Error('код не загрузился'));
    await expect(client.retry('main')).rejects.toThrow('не загрузился');
    expect(said(client).check).toBeUndefined();
    expect(rowsSaid(client)).toEqual([PAGE_NOTES.unconfirmed]);

    codes.screen = screen;
    end.answer('listTasks', ok(TASKS));
    await client.retry('main');

    expect(said(client)).toEqual(
      words(about(CREATE, PAGE_NOTES.unconfirmed), true),
    );
    expect(rowsSaid(client)).toEqual([]);
  });

  describe('код корня не загрузился — слой всё равно закрыт (Н3)', () => {
    test('выход из окна', async () => {
      const { codes, broken } = breakable();
      const { client } = tab(answered(), codes, [
        { screen: MainMenuScreenDef, region: 'modal' },
      ]);
      await client.route('/assigned');
      await client.openLink({ screen: MENU_ID, params: {} });
      broken.add(TaskListScreenDef.name);

      await expect(client.submit('modal', 'close', {})).rejects.toThrow();

      expect(client.region('modal').status).toBe('empty');
      expect(said(client)).toEqual(words('Работа закончена'));
    });

    test('переход из окна', async () => {
      const { client, end, code, registered } = await rewriting([
        { screen: RewriteScreenDef, region: 'modal' },
        { screen: RegisteredScreenDef, region: 'main' },
      ]);
      await client.openLink({
        screen: 'rewriteUi/forms/rewrite',
        params: {},
      });
      end.answer('createTask', ok({ taskId: TASK_A }));
      code.leaves = true;
      registered.broken = true;

      await expect(
        client.submit('modal', 'register', { title: 'Хлеб' }),
      ).rejects.toThrow('не загрузился');

      expect(client.region('modal').status).toBe('empty');
      expect(said(client)).toEqual(words(about(REGISTER, PAGE_NOTES.unread)));
    });
  });

  describe('поздний «назад» не стирает сказанное в соседней области (Н4)', () => {
    const SIDE = `/?_side=${encodeURIComponent('/assigned')}`;

    /**
     * «Закрыть» корня ждёт очереди за «Создать»; в `side` тем временем
     * выбрали задачу и нажали «Выполнить выбранные».
     */
    const closing = async (work: Answer) => {
      const end = answered()
        .answer('listAssignedTasks', ok([stateOf(TASK_A, 'Хлеб', 'open')]))
        .answer('completeTasks', work)
        .answer('createTask', forbidden);
      const t = await booted(
        new MemoryPageHistory('/assigned'),
        undefined,
        end,
      );
      await t.client.route(SIDE);
      await t.client.local('side', 'toggle', { taskId: TASK_A });
      end.hold('createTask');
      const creatingNow = create(t.client);
      await end.flush();
      const leaving = t.client.submit('main', 'close', {});
      await end.flush();
      await t.client.submit('side', 'completeSelected', {});
      const answer = async () => {
        end.release('createTask');
        await Promise.all([creatingNow, leaving]);
        await end.flush();
      };
      return { ...t, answer };
    };

    test('вопрос остаётся', async () => {
      const { client, answer } = await closing(ok({}));

      await answer();

      expect(client.region('side').confirm).toBeDefined();
      expect(client.region('main').address?.screen).toBe(LIST_ID);
    });

    test('сомнение остаётся', async () => {
      const { client, answer } = await closing(silence);
      await client.confirm('side');
      expect(said(client, 'side')).toEqual(
        words(
          about(
            'Выполнить выбранные',
            `${ErrorText.of(silent).summary}. ${UNSURE}`,
          ),
          true,
        ),
      );

      await answer();

      expect(said(client, 'side')).toEqual(
        words(
          about(
            'Выполнить выбранные',
            `${ErrorText.of(silent).summary}. ${UNSURE}`,
          ),
          true,
        ),
      );
    });

    test('исход действия в пути доходит', async () => {
      const { client, end, answer } = await closing(silence);
      end.hold('completeTasks');
      const working = client.confirm('side');
      await end.flush();

      await answer();
      end.release('completeTasks');
      await working;

      expect(said(client, 'side')).toEqual(
        words(
          about(
            'Выполнить выбранные',
            `${ErrorText.of(silent).summary}. ${UNSURE}`,
          ),
          true,
        ),
      );
    });
  });

  describe('слова, которые держали только перебор и чтение кода', () => {
    test('выход без подписи на непрочитанный экран — «выполнено» сказано', async () => {
      const { client, end, code } = await rewriting();
      end.answer('createTask', ok({ taskId: TASK_A }));
      code.quits = true;
      code.unreadable = true;

      const outcome = await client.submit('main', 'register', {
        title: 'Хлеб',
      });

      expect(outcome.kind).toBe('exited');
      expect(said(client)).toEqual(words(about(REGISTER, PAGE_NOTES.unread)));
    });

    test('подпись выхода «назад» переживает обрыв и перечитывание', async () => {
      const { client, end } = await stepped();
      await client.submit('main', 'close', {});
      await end.flush();
      const { note } = client.region('main');
      expect(note).toBeDefined();

      end.drop();
      await client.attach(nextEnd());

      expect(said(client)).toEqual(words(note));
    });

    test('смена прав: пока ждали действие, ушли с экрана — новый экран лишний раз не читается', async () => {
      const { client, end } = await listed(
        answered().answer('completeTask', ok({})),
      );
      end.hold('listTasks');
      end.emit({ kind: 'context', context: CONTEXT });
      await end.flush();
      end.hold('completeTask');
      const sending = complete(client);
      await end.flush();
      end.release('listTasks');
      await end.flush();
      await client.route('/assigned');

      end.release('completeTask');
      await sending;
      await end.flush();

      // `listTasks` после действия — чтение ядра на прежнем экземпляре.
      expect(
        end.names().filter((name) => name === 'listAssignedTasks'),
      ).toHaveLength(1);
    });
  });
});

describe('PageClient.decline — «Отмена» вопроса', () => {
  /** Список с отмеченной задачей и заданным вопросом. */
  const asked = async (end: StubEnd) => {
    const t = await listed(end);
    await t.client.local('main', 'toggle', { taskId: TASK_A });
    await t.client.submit('main', 'completeSelected', {});
    return t;
  };
  const completions = () =>
    new StubEnd()
      .answer('listTasks', ok(TASKS))
      .answer('completeTasks', ok({}));

  test('вопрос снят: «Да» после отмены — disabled, вызова нет', async () => {
    const end = completions();
    const { client } = await asked(end);

    expect(client.decline('main')).toBe(true);

    expect(client.region('main').confirm).toBeUndefined();
    expect(await client.confirm('main')).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
    expect(end.names()).toEqual(['listTasks']);
  });

  test('«Да» в пути — false, вопрос на месте, действие исполнено один раз', async () => {
    const end = completions().hold('completeTasks');
    const { client } = await asked(end);
    const yes = client.confirm('main');
    await end.flush();

    expect(client.decline('main')).toBe(false);
    expect(client.region('main').confirm).toBeDefined();

    end.release('completeTasks');
    expect((await yes).kind).toBe('stayed');
    expect(end.names().filter((uc) => uc === 'completeTasks')).toHaveLength(1);
    expect(client.decline('main')).toBe(true);
  });

  test('сомнение рядом с вопросом остаётся: заметка и check на месте', async () => {
    const end = completions().answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    const { client } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    const { note, check, confirm } = client.region('main');
    expect([note === undefined, check, confirm === undefined]).toEqual([
      false,
      true,
      false,
    ]);

    client.decline('main');

    expect(client.region('main').confirm).toBeUndefined();
    expect(client.region('main').note).toBe(note as string);
    expect(client.region('main').check).toBe(true);
  });

  test('спросили заново после отмены — вопрос виден', async () => {
    const { client } = await asked(completions());
    client.decline('main');

    await client.submit('main', 'completeSelected', {});

    expect(client.region('main').confirm?.action).toBe('completeSelected');
  });

  test('отменённый вопрос не держит чтение после занятого ключа', async () => {
    const end = completions().answer(
      'completeTask',
      err(
        ErrorDef.serialize(
          CoreErrors.REQUEST_CONFLICT.make({
            requestId: 'r-1',
            reason: 'input',
          }),
        ),
      ),
    );
    const { client } = await listed(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    end.answer('listTasks', ok(TASKS.slice(1))).hold('listTasks');
    const revision = client.region('main').view?.revision ?? 0;
    const taken = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_B },
      revision,
    );
    await end.flush();
    expect(client.region('main').refreshing).toBe(true);
    await client.submit('main', 'completeSelected', {});
    client.decline('main');

    end.release('listTasks');
    await taken;

    expect(JSON.stringify(client.region('main').view?.data)).not.toContain(
      TASK_A,
    );
    expect(client.region('main').confirm).toBeUndefined();
  });

  test('без вопроса и в пустой области — true', async () => {
    const { client } = await listed(completions());

    expect([client.decline('main'), client.decline('side')]).toEqual([
      true,
      true,
    ]);
  });
});

// D-UI-250 на странице: чтение по сигналу не ответило — прежний экран стоит,
// пока ядро повторяет; действие на нём сначала догоняет.
describe('PageClient — несвежий экран', () => {
  const silence = err(
    ErrorDef.serialize(
      CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
    ),
  );
  const CHANGED = [stateOf(TASK_A, 'Батон', 'open'), ...TASKS.slice(1)];
  const BEHIND = PAGE_NOTES.behind;
  const COMMANDS = ['createTask', 'completeTask', 'completeTasks'];

  const serving = () => answered().answer('completeTask', ok({}));
  const commands = (end: StubEnd) =>
    end.names().filter((name) => COMMANDS.includes(name));
  const revision = (client: PageClient) =>
    client.region('main').view?.revision ?? 0;

  /** Сигнал по подписке списка, открытой последней, — чтение не ответило. */
  const miss = async (end: StubEnd, eventId = 'e-1') => {
    end.answer('listTasks', silence);
    const watch = end.sent.findLast(
      (m) => m.kind === 'watch' && m.address.screen === LIST_ID,
    );
    await end.deliver(
      signalOf(watch?.kind === 'watch' ? watch.watch : '', eventId),
    );
  };

  const behind = async (end = serving(), codes?: AppCodeLoaders) => {
    const t = tab(end, codes);
    await t.client.route('/');
    await miss(t.end);
    return t;
  };

  /** Все сроки повтора вышли, сервис так и молчит. */
  const exhaust = async ({ clock, end }: ReturnType<typeof tab>) => {
    for (let turn = 0; turn < 3; turn += 1) {
      const [ms] = clock.pending();
      expect(ms).toBeDefined();
      clock.advance(ms ?? 0);
      await end.flush();
    }
    expect(clock.pending()).toEqual([]);
  };

  test('повторы кончились: заметка и «Обновить»; не ответило — на месте, ответило — сняты', async () => {
    const t = await behind();
    const { client, end } = t;
    await exhaust(t);
    expect(client.region('main')).toMatchObject({
      stale: 'behind',
      note: BEHIND,
      catchUp: true,
    });

    const updating = client.check('main');
    expect(client.region('main').refreshing).toBe(true);
    await updating;
    expect(client.region('main')).toMatchObject({
      refreshing: false,
      note: BEHIND,
      catchUp: true,
    });

    end.answer('listTasks', ok(TASKS));
    await client.check('main');

    const state = client.region('main');
    expect([state.stale, state.note, state.catchUp]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test('без связи при «обновить не удалось» — только «без связи»', async () => {
    const t = await behind();
    await exhaust(t);

    t.end.drop();

    const { stale, note, catchUp } = t.client.region('main');
    expect([stale, catchUp]).toEqual(['offline', undefined]);
    expect(note ?? '').not.toContain(BEHIND);
  });

  test('слова о сделанном остаются после заметки', async () => {
    const t = tab(serving());
    await t.client.route('/');
    await t.client.submit('main', 'create', { title: 'Яйца' });
    await miss(t.end);
    await exhaust(t);

    expect(t.client.region('main').note).toBe(`${BEHIND} Задача создана`);
  });

  test('«Данные обновились» рядом с «обновить не удалось» не показывается', async () => {
    const t = await listed(serving());
    const { client, end } = t;
    const captured = revision(client);
    end.emit(signalOf(watchOf(end, LIST_ID), 'e-0'));
    await end.flush();
    await client.submitInput('main', 'open', { taskId: TASK_A }, captured);
    expect(client.region('main').note).toBe(PAGE_NOTES.stale);
    await miss(end, 'e-2');
    expect(client.region('main').stale).toBe('behind');

    await exhaust(t);

    expect(client.region('main')).toMatchObject({
      stale: 'behind',
      note: BEHIND,
    });
  });

  test('о несделанном деле рядом с «обновить не удалось» сказано', async () => {
    const t = await behind();
    const { client, end } = t;
    end.answer('listTasks', ok(CHANGED));
    await client.submit('main', 'create', { title: 'Яйца' });
    await miss(end, 'e-2');

    await exhaust(t);

    expect(client.region('main')).toMatchObject({
      stale: 'behind',
      note: `${BEHIND} ${about(CREATE, PAGE_NOTES.unsavedFresh)}`,
    });
  });

  test('сомнение и несвежесть вместе: кнопка одна, «Проверить» снимает обе', async () => {
    const end = serving().answer('createTask', silence);
    const t = tab(end);
    const { client } = t;
    await client.route('/');
    await client.submit('main', 'create', { title: 'Яйца' });
    await miss(end);
    await exhaust(t);

    const doubted = client.region('main');
    expect([doubted.check, doubted.catchUp]).toEqual([true, undefined]);
    expect(doubted.stale).toBe('behind');
    expect(doubted.note).toStartWith(BEHIND);
    expect(doubted.note).toContain(FORM_TEXTS.unsure);

    end.answer('listTasks', ok(TASKS));
    await client.check('main');

    const state = client.region('main');
    expect([state.stale, state.catchUp]).toEqual([undefined, undefined]);
    expect(state.note).toBe(about(CREATE, PAGE_NOTES.checked));
  });

  const presses: {
    readonly name: string;
    readonly uc: string;
    readonly done: ActionOutcome['kind'];
    readonly deed: string;
    readonly ask?: (client: PageClient) => Promise<unknown>;
    readonly press: (client: PageClient) => Promise<ActionOutcome>;
  }[] = [
    {
      name: 'submit',
      uc: 'createTask',
      done: 'exited',
      deed: CREATE,
      press: (client) => client.submit('main', 'create', { title: 'Яйца' }),
    },
    {
      name: 'submitInput',
      uc: 'completeTask',
      done: 'stayed',
      deed: COMPLETE,
      press: (client) =>
        client.submitInput(
          'main',
          'complete',
          { taskId: TASK_A },
          revision(client),
        ),
    },
    {
      name: 'confirm',
      uc: 'completeTasks',
      done: 'stayed',
      deed: 'Выполнить выбранные',
      ask: async (client) => {
        await client.local('main', 'toggle', { taskId: TASK_A });
        await client.submit('main', 'completeSelected', {});
      },
      press: (client) => client.confirm('main'),
    },
  ];

  /** Вопрос, если он нужен действию, задан до молчания. */
  const asked = async ({ ask }: (typeof presses)[number]) => {
    const t = tab(serving());
    await t.client.route('/');
    await ask?.(t.client);
    await miss(t.end);
    return t;
  };

  describe.each(presses)('действие на несвежем виде: $name', (action) => {
    test('данные те же — один вызов на свежей ревизии', async () => {
      const { client, end } = await asked(action);
      end.answer('listTasks', ok(TASKS)).hold(action.uc);

      const pressing = action.press(client);
      await end.flush();

      expect(end.names().at(-2)).toBe('listTasks');
      expect(commands(end)).toEqual([action.uc]);
      end.release(action.uc);
      expect((await pressing).kind).toBe(action.done);
    });

    test('данные изменились — stale, вызова нет, вопрос снят', async () => {
      const { client, end } = await asked(action);
      end.answer('listTasks', ok(CHANGED));

      const outcome = await action.press(client);

      expect(outcome.kind).toBe('stale');
      expect(commands(end)).toEqual([]);
      expect(client.region('main')).toMatchObject({
        stale: 'revision',
        note: about(action.deed, PAGE_NOTES.unsavedFresh),
      });
      expect(client.region('main').confirm).toBeUndefined();
    });

    test('чтение снова молчит — один вызов как есть', async () => {
      const { client, end } = await asked(action);
      const reads = end.names().length;

      const outcome = await action.press(client);

      expect(outcome.kind).toBe(action.done);
      expect(end.names().slice(reads, reads + 2)).toEqual([
        'listTasks',
        action.uc,
      ]);
      expect(commands(end)).toEqual([action.uc]);
    });
  });

  test('жест по ревизии старее показанной: те же данные не спасают — stale', async () => {
    const { client, end } = tab(serving());
    await client.route('/');
    const old = revision(client);
    await end.deliver(signalOf(watchOf(end, LIST_ID), 'e-0'));
    await miss(end);
    end.answer('listTasks', ok(TASKS));

    const outcome = await client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      old,
    );

    expect(outcome.kind).toBe('stale');
    expect(commands(end)).toEqual([]);
  });

  const complete = (client: PageClient) =>
    client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      revision(client),
      (view) => view.data,
    );

  test('повтор нажатия, пока догоняем, — один вызов; ожидаемый итог не мигает', async () => {
    const { client, end } = await behind();
    end.answer('listTasks', ok(TASKS)).hold('listTasks').hold('completeTask');
    const log = journal(client, 'main');

    const first = complete(client);
    const second = complete(client);
    await end.flush();

    expect(commands(end)).toEqual([]);
    expect(log.filter((state) => state.expected)).toEqual([]);
    end.release('listTasks');
    await end.flush();
    expect(client.region('main').expected).toBe(true);
    end.release('completeTask');
    expect(await second).toBe(await first);
    expect(commands(end)).toEqual(['completeTask']);
    const shown = log.filter(
      (state, i) => state.expected && !log[i - 1]?.expected,
    );
    expect(shown).toHaveLength(1);
  });

  test('чтение снова молчит: ожидаемый итог показан над прежними данными', async () => {
    const { client, end } = await behind();
    end.hold('completeTask');

    const pressing = complete(client);
    await end.flush();

    expect(client.region('main')).toMatchObject({
      stale: 'behind',
      expected: true,
    });
    end.release('completeTask');
    await pressing;
  });

  test('сигнал во время догоняющего чтения: ждём и его, те же данные — вызов', async () => {
    const { client, end } = await behind();
    end.answer('listTasks', ok(TASKS)).hold('listTasks');
    const pressing = complete(client);
    await end.flush();
    const signalled = end.deliver(signalOf(watchOf(end, LIST_ID), 'e-2'));

    end.releaseFirst('listTasks');
    await end.flush();
    expect(commands(end)).toEqual([]);
    end.release('listTasks');
    await signalled;

    expect((await pressing).kind).toBe('stayed');
    expect(commands(end)).toEqual(['completeTask']);
  });

  /**
   * Код списка с начальными значениями и режимом правки, которые меняются
   * помимо данных вида.
   */
  class DraftList extends TaskListScreenCode {
    title = 'Новая задача';
    readonly version: Record<string, number> = {};

    override defaults(name: string) {
      return name === 'create' ? { title: this.title } : super.defaults(name);
    }

    override editing(name: string) {
      const version = this.version[name];
      return version === undefined ? undefined : { version };
    }
  }

  const drafting = () => {
    const draft = new DraftList();
    const codes = exampleCodes({ list: draft }, ExamplePagesUiAppDef);
    return { codes, draft };
  };

  /** Начальные значения сменились, пока экран был несвежим. */
  const redrafted = async (
    change: (draft: DraftList) => void,
    ask?: (client: PageClient) => Promise<unknown>,
  ) => {
    const { codes, draft } = drafting();
    const t = tab(serving(), codes);
    await t.client.route('/');
    await ask?.(t.client);
    await miss(t.end);
    t.end.answer('listTasks', ok(TASKS));
    change(draft);
    return t;
  };

  const retitled = (draft: DraftList) => {
    draft.title = 'Другая';
  };

  test('у соседнего действия сменилось начальное значение — нажатие проходит', async () => {
    const { client, end } = await redrafted(retitled);

    const outcome = await client.submit('main', 'complete', {
      taskId: TASK_A,
    });

    expect(outcome.kind).toBe('stayed');
    expect(commands(end)).toEqual(['completeTask']);
  });

  test('у своей формы сменилось начальное значение — stale', async () => {
    const { client, end } = await redrafted(retitled);

    const outcome = await client.submit('main', 'create', { title: 'Яйца' });

    expect(outcome.kind).toBe('stale');
    expect(commands(end)).toEqual([]);
  });

  test('жесту поля своего действия не помеха', async () => {
    const { client, end } = await redrafted(retitled);

    const outcome = await client.submitInput(
      'main',
      'create',
      { title: 'Яйца' },
      revision(client),
    );

    expect(outcome.kind).toBe('exited');
    expect(commands(end)).toEqual(['createTask']);
  });

  test('у своей формы сменился режим правки — stale', async () => {
    const { client, end } = await redrafted((draft) => {
      draft.version.create = 2;
    });

    const outcome = await client.submit('main', 'create', { title: 'Новая' });

    expect(outcome.kind).toBe('stale');
    expect(commands(end)).toEqual([]);
  });

  const selected = async (client: PageClient) => {
    await client.local('main', 'toggle', { taskId: TASK_A });
  };

  test('«Да» на вопрос формы сверяет поля, на вопрос жеста — нет', async () => {
    const edited = (draft: DraftList) => {
      draft.version.completeSelected = 2;
    };
    const form = await redrafted(edited, async (client) => {
      await selected(client);
      await client.submit('main', 'completeSelected', {});
    });
    const gesture = await redrafted(edited, async (client) => {
      await selected(client);
      await client.submitInput(
        'main',
        'completeSelected',
        {},
        revision(client),
      );
    });

    expect((await form.client.confirm('main')).kind).toBe('stale');
    expect((await gesture.client.confirm('main')).kind).toBe('stayed');
  });

  test('связь оборвалась, пока ядро повторяет: «без связи»; вернулась — свежий экран без повторов', async () => {
    const { client, end, clock } = await behind();
    end.drop();
    expect(client.region('main').stale).toBe('offline');
    const next = nextEnd();

    await client.attach(next);

    const { stale, catchUp, view } = client.region('main');
    expect([stale, catchUp, view?.behind]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(clock.pending()).toEqual([]);
  });

  test('связь оборвалась, пока догоняем нажатие, — unavailable, вызова нет', async () => {
    const { client, end } = await behind();
    end.hold('listTasks');
    const pressing = complete(client);
    await end.flush();

    end.drop();

    expect(await pressing).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
    expect(commands(end)).toEqual([]);
    expect(end.afterBreak.filter((m) => m.kind === 'call')).toEqual([]);
  });

  test.each([
    { name: 'переход', leave: (client: PageClient) => client.route('/menu') },
  ])('экран ушёл из области ($name) — повторов нет', async ({ leave }) => {
    const { client, clock } = await behind();
    expect(clock.pending()).toHaveLength(1);

    await leave(client);

    expect(clock.pending()).toEqual([]);
  });

  test('закрытая область — повторов нет', async () => {
    const end = serving();
    const { client, clock } = tab(end);
    await client.route('/');
    await client.submit('main', 'open', { taskId: TASK_B });
    const region = client.region('side').view ? 'side' : 'modal';
    expect(client.region(region).view?.screen).toBe(CARD_ID);
    end.answer('listTasks', silence);
    await end.deliver(signalOf(watchOf(end, CARD_ID), 'e-1'));
    expect(clock.pending()).toHaveLength(1);

    client.close(region);
    await end.flush();

    expect(clock.pending()).toEqual([]);
  });
});

/** Список, где «Выполнить» строки спрашивает подтверждение: в учебном наборе такого нет. */
const AskedListDef = ScreenDef.define({
  name: 'askedList',
  label: 'Задачи',
  description: 'Список с подтверждением у строки.',
  params: v.strictObject({}),
  reads: [ListTasksUcDef],
  data: v.object({
    tasks: v.pipe(
      v.array(
        v.object({
          uuid: v.pipe(v.string(), v.description('Идентификатор')),
          title: v.pipe(v.string(), v.description('Название')),
        }),
      ),
      v.description('Задачи'),
    ),
  }),
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Отмечает задачу выполненной.',
      input: v.object({ taskId: F.uuid('задачи') }),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
      uc: CompleteTaskUcDef,
      confirm: { label: 'Выполнить?', description: 'Вернуть нельзя.' },
    },
  },
});

class AskedListCode extends ScreenCode<typeof AskedListDef> {
  override readonly actions: Partial<ActionSteps<typeof AskedListDef>> = {
    complete: {
      command: ({ input }) => input,
      done: () => AskedListDef.at({}),
    },
  };

  override async load({
    read,
  }: LoadContext<typeof AskedListDef>): Promise<
    Result<DataOf<typeof AskedListDef>, DomainError>
  > {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return listed;
    return ok({
      tasks: listed.value.map(({ uuid, title }) => ({ uuid, title })),
    });
  }
}

const askedList = async (end: StubEnd) => {
  const scene = new UiScene({ screens: [AskedListDef], entries: {} });
  const app = UiAppDef.define({
    name: 'asked',
    label: 'Список',
    description: 'Приложение из одного списка.',
    set: scene.set,
    channel: PAGE_CHANNEL,
    stories: [],
    entries: { start: UiScene.entry(AskedListDef, {}) },
  });
  const client = new PageClient({
    app,
    codes: AppCodeLoaders.of(app, [
      CodeLoaders.of(scene.module, [
        CodeLoader.screen(AskedListDef, async () => new AskedListCode()),
      ]),
    ]),
    routes: [],
    end,
    observer: new MemoryUiObserver(),
  });
  await client.route('/');
  return client;
};

describe('PageClient — слова называют дело', () => {
  /** «Выполнить» первой строки в пути, связь пропала. */
  const cut = async () => {
    const end = answered().answer('completeTask', ok({})).hold('completeTask');
    const t = await listed(end);
    const sending = t.client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      t.client.region('main').view?.revision ?? 0,
    );
    await end.flush();
    end.drop();
    await sending;
    return t;
  };

  test('дело сделано, строки в перечитанном списке нет — имя то же', async () => {
    const { client } = await cut();
    await client.attach(nextEnd().answer('listTasks', ok(TASKS.slice(1))));

    expect(client.region('main').note).toBe(
      about(COMPLETE, PAGE_NOTES.unconfirmed),
    );
  });

  test('через вопрос: имя то же, и когда строки потом нет', async () => {
    const end = answered().answer('completeTask', ok({})).hold('completeTask');
    const client = await askedList(end);
    await client.submit('main', 'complete', { taskId: TASK_A });
    const sending = client.confirm('main');
    await end.flush();
    end.drop();
    await sending;
    await client.attach(nextEnd().answer('listTasks', ok(TASKS.slice(1))));

    expect(client.region('main').note).toBe(
      about('Выполнить — Хлеб', PAGE_NOTES.unconfirmed),
    );
  });

  test('чужая правка у действия строки без формы — «повтори», а не «введённое осталось»', async () => {
    const stale = CoreErrors.VERSION_CONFLICT.make({
      aggregate: 'task',
      uuid: TASK_A,
    });
    const { client } = await listed(
      answered().answer('completeTask', err(ErrorDef.serialize(stale))),
    );

    await client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );

    expect(client.region('main').note).toBe(
      about(COMPLETE, PAGE_NOTES.unsavedFresh),
    );
  });

  const EARLIER =
    'Более раннее нажатие: записалось ли, неизвестно. Проверь, прежде чем повторить.';

  test('та же форма дважды: первая без ответа, вторая удалась — о первой «более раннее»', async () => {
    const t = await rewriting();
    t.end.answer(
      'createTask',
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    await t.client.submit('main', 'register', { title: 'Яйца' });
    t.end.answer('createTask', ok({ taskId: TASK_A }));

    await t.client.submit('main', 'register', { title: 'Сыр' });

    expect(t.client.region('main').note).toContain(about(REGISTER, EARLIER));
    expect(t.client.region('main').check).toBe(true);
  });

  /** Две строки подряд при живой связи: вторая ждёт очереди и не уходит. */
  const twice = async () => {
    const end = answered().answer('completeTask', ok({})).hold('completeTask');
    const t = await listed(end);
    const press = (taskId: string) =>
      t.client.submitInput(
        'main',
        'complete',
        { taskId },
        t.client.region('main').view?.revision ?? 0,
      );
    const first = press(TASK_A);
    const second = press(TASK_B);
    await end.flush();
    end.answer(
      'listTasks',
      ok(
        TASKS.map((task) =>
          task.uuid === TASK_A
            ? { ...task, status: 'done' as const, version: 2 }
            : task,
        ),
      ),
    );
    end.release('completeTask');
    expect((await first).kind).toBe('stayed');
    expect((await second).kind).toBe('stale');
    expect(end.names().filter((n) => n === 'completeTask')).toHaveLength(1);
    await end.flush();
    return t;
  };
  const SECOND = about('✅ Выполнить — Молоко', PAGE_NOTES.unsavedFresh);

  test('два нажатия подряд у разных строк: ушло одно, о втором сказано', async () => {
    const { client } = await twice();

    expect(client.region('main')).toMatchObject({
      note: SECOND,
      stale: 'revision',
    });
  });

  test('сказанное о неушедшем переживает перечитывание после обрыва', async () => {
    const { client, end } = await twice();

    end.drop();
    await client.attach(nextEnd());

    expect(client.region('main').stale).toBeUndefined();
    expect(client.region('main').note).toBe(SECOND);
  });
});

// Слова области — того человека, который нажимал (D-UI-272): на общей вкладке
// другой не видит ни заголовка чужой задачи, ни «Проверить», ни вопроса.
describe('PageClient — сменился человек: слов прежнего на странице нет', () => {
  const silence = err(
    ErrorDef.serialize(
      CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
    ),
  );
  const other = {
    ...CONTEXT,
    subject: { uuid: testUuid(9), roles: [] },
  };
  const roles = {
    ...CONTEXT,
    subject: { uuid: SUBJECT_ID, roles: ['admin'] },
  };
  const words = (client: PageClient) => {
    const { note, check, confirm } = client.region('main');
    return { note, check, confirm };
  };
  const NONE = { note: undefined, check: undefined, confirm: undefined };

  /** Сомнение с «Проверить» стоит, и задан вопрос. */
  const doubtful = async () => {
    const end = answered().answer('createTask', silence);
    const t = await listed(end);
    await t.client.submit('main', 'create', { title: 'Яйца' });
    await t.client.local('main', 'toggle', { taskId: TASK_A });
    await t.client.submit('main', 'completeSelected', {});
    expect(words(t.client)).toMatchObject({ check: true });
    expect(words(t.client).confirm).toBeDefined();
    return t;
  };

  test('пришёл другой: ни заметки, ни «Проверить», ни вопроса', async () => {
    const { client } = await doubtful();

    await client.attach(nextEnd(other));

    expect(words(client)).toEqual(NONE);
  });

  test('обрыв посреди «Выполнить», пришёл другой — дело не названо', async () => {
    const end = answered().answer('completeTask', ok({})).hold('completeTask');
    const { client } = await listed(end);
    const sending = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
    await end.flush();
    end.drop();
    await sending;

    await client.attach(nextEnd(other));

    expect(words(client)).toEqual(NONE);
    expect(client.leftActs().get()).toEqual([]);
  });

  test.each([
    { name: 'отказ', answer: silence },
    { name: 'удача', answer: ok({}) },
  ])('поздний исход прежнего ($name) новому не сказан', async ({ answer }) => {
    const end = answered().answer('completeTask', answer).hold('completeTask');
    const { client } = await listed(end);
    const sending = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
    await end.flush();
    // Новое соединение встало раньше, чем пришёл ответ по прежнему.
    const attaching = client.attach(nextEnd(other));
    await end.flush();
    end.release('completeTask');
    await Promise.all([attaching, sending]);
    await end.flush();

    expect(words(client)).toEqual(NONE);
    expect(client.leftActs().get()).toEqual([]);
  });

  test('тот же человек, в том числе с другими ролями на том же соединении, — слова на месте', async () => {
    const { client, end } = await doubtful();
    const { note } = client.region('main');

    await end.deliver({ kind: 'context', context: roles });

    expect(client.region('main').note).toBe(note);
    await client.attach(nextEnd(roles));
    expect(client.region('main').note).toBe(note);
  });

  test('вход закончился — слова на месте; тот же вернулся — на месте, другой — нет', async () => {
    const { client, end } = await doubtful();
    const { note } = client.region('main');
    const { subject: _, ...anonymous } = CONTEXT;

    await end.deliver({ kind: 'context', context: anonymous });
    expect(client.region('main').note).toBe(note);
    await client.attach(nextEnd());
    expect(client.region('main').note).toBe(note);
    await client.attach(nextEnd(other));
    expect(client.region('main').note).toBeUndefined();
  });

  test('другие роли на новом соединении — другой человек: заметка снята', async () => {
    const { client } = await doubtful();

    await client.attach(nextEnd(roles));

    expect(words(client)).toEqual(NONE);
  });

  const { subject: _, ...anonymous } = CONTEXT;
  const guest = anonymous as typeof CONTEXT;

  test.each([
    {
      how: 'context',
      signIn: (_client: PageClient, end: StubEnd) =>
        end.deliver({ kind: 'context', context: CONTEXT }),
    },
    {
      how: 'attach',
      signIn: (client: PageClient) => client.attach(nextEnd()),
    },
  ])('гость вошёл ($how) — сомнение и «Проверить» на месте', async (row) => {
    const end = new StubEnd(guest)
      .answer('listTasks', ok(TASKS))
      .answer('createTask', silence);
    const { client } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    const { note } = client.region('main');
    expect(note).toBeDefined();

    await row.signIn(client, end);

    // Новое соединение перечитало экран — слова о том же деле, уже без причины.
    expect(client.region('main').note).toBe(
      row.how === 'attach' ? about(CREATE, PAGE_NOTES.unconfirmed) : note,
    );
    expect(client.region('main').check).toBe(true);
  });

  /** Гость нажал «Зарегистрировать», вошёл, и чтение не дождалось исхода. */
  const enteredMidway = async (answer: Answer) => {
    const t = await rewriting([], guest);
    t.code.leaves = true;
    t.end.answer('createTask', answer).hold('createTask');
    const sending = t.client.submit('main', 'register', { title: 'Хлеб' });
    await t.end.flush();
    t.end.emit({ kind: 'context', context: CONTEXT });
    await t.end.flush();
    t.clock.advance(RENEW_WAIT_MS);
    await t.end.flush();
    expect(t.client.region('main').note).toBeDefined();
    const answered = async () => {
      t.end.release('createTask');
      await sending;
      await t.end.flush();
    };
    return { ...t, answered };
  };

  test('гость вошёл посреди долгого дела, ответа нет — сомнение названо', async () => {
    const t = await enteredMidway(silence);

    await t.answered();

    expect(t.client.region('main').note).toBe(
      '«Зарегистрировать». Сервис недоступен. Записалось ли, неизвестно. Проверь, прежде чем повторить.',
    );
    expect(t.client.region('main').check).toBe(true);
  });

  test('гость вошёл посреди долгого дела, удача — переход исполнен', async () => {
    const t = await enteredMidway(ok({ taskId: TASK_A }));

    await t.answered();

    expect(t.client.region('side').view?.screen).toContain('registered');
    expect(t.client.region('main').note).toBeUndefined();
  });

  test('нажал гость, вошёл А, пришёл Б — ни слов, ни позднего исхода', async () => {
    const end = new StubEnd(guest)
      .answer('listTasks', ok(TASKS))
      .answer('createTask', silence)
      .answer('completeTask', silence)
      .hold('completeTask');
    const { client, clock } = await listed(end);
    await client.submit('main', 'create', { title: 'Яйца' });
    const sending = client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );
    await end.flush();
    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();
    clock.advance(RENEW_WAIT_MS);
    await end.flush();

    const attaching = client.attach(nextEnd(other));
    await end.flush();
    end.release('completeTask');
    await Promise.all([attaching, sending]);
    await end.flush();

    expect(words(client)).toEqual(NONE);
    expect(client.leftActs().get()).toEqual([]);
  });

  test('имя дела не в снимке вкладки', async () => {
    const { client } = await doubtful();

    expect(JSON.stringify(client.snapshot())).not.toContain('Создать задачу');
  });
});

// Возврат на вкладку: `refresh()` перечитывает показанные экраны тем же
// путём, что сигнал; под вопросом и во время действия чтение остаётся в долгу.
describe('PageClient.refresh — перечитывание показанного', () => {
  const silence = err(
    ErrorDef.serialize(
      CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
    ),
  );
  const forbidden = err(ErrorDef.serialize(denied));
  const CHANGED = [stateOf(TASK_A, 'Батон', 'open'), ...TASKS.slice(1)];

  const serving = () => answered().answer('completeTask', ok({}));
  /** Сколько раз читали UC `uc`. */
  const reads = (end: StubEnd, uc = 'listTasks') =>
    end.names().filter((name) => name === uc).length;
  const complete = (client: PageClient) =>
    client.submitInput(
      'main',
      'complete',
      { taskId: TASK_A },
      client.region('main').view?.revision ?? 0,
    );

  test('три области — по одному чтению на показанный экран', async () => {
    const { client, end } = await layered();
    const before = end.names().length;

    client.refresh();
    await end.flush();

    expect(end.names().slice(before).sort()).toEqual([
      'listAssignedTasks',
      'listTasks',
      'listTasks',
    ]);
  });

  test('пустые области не читаются', async () => {
    const { client, end } = await listed();

    client.refresh();
    await end.flush();

    expect(end.names()).toEqual(['listTasks', 'listTasks']);
  });

  test('грузящаяся область не читается', async () => {
    const { codes, release } = holdable();
    const { client, end } = tab(undefined, codes);
    const opening = client.route('/');

    client.refresh();
    release();
    await opening;
    await end.flush();

    expect(end.names()).toEqual(['listTasks']);
  });

  test('без связи не читается ничего: перечитает `attach`, по разу', async () => {
    const { client, end } = await layered();
    end.drop();

    client.refresh();
    const next = nextEnd();
    await client.attach(next);
    await next.flush();

    expect(end.afterBreak).toEqual([]);
    expect(next.names().sort()).toEqual([
      'listAssignedTasks',
      'listTasks',
      'listTasks',
    ]);
  });

  test('те же данные: вид, выбор, замечания полей и сомнение с «Проверить» прежние', async () => {
    const { client, end } = await listed(
      serving().answer('createTask', silence),
    );
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'create', { title: 'Яйца' });
    await client.submit('main', 'create', { title: '' });
    const before = client.region('main');
    expect([before.check, before.issues.length]).toEqual([true, 1]);

    client.refresh();
    await end.flush();

    const after = client.region('main');
    expect(reads(end)).toBe(2);
    expect(after.refreshing).toBe(false);
    expect(after.view?.data).toEqual(before.view?.data);
    expect(after.view?.state).toEqual(before.view?.state);
    expect([after.issues, after.note, after.check]).toEqual([
      before.issues,
      before.note,
      true,
    ]);
  });

  /** Список с заданным вопросом в `main` и поручениями в `side`. */
  const asked = async (end = serving()) => {
    const t = await listed(end);
    await t.client.openLink(ASSIGNED);
    await t.client.local('main', 'toggle', { taskId: TASK_A });
    await t.client.submit('main', 'completeSelected', {});
    expect(t.client.region('main').confirm).toBeDefined();
    return t;
  };

  test('вопрос стоит: область не читается, вопрос тот же; соседняя прочитана сразу', async () => {
    const { client, end } = await asked();
    const { confirm } = client.region('main');

    client.refresh();
    client.refresh();
    await end.flush();

    expect(reads(end)).toBe(1);
    expect(reads(end, 'listAssignedTasks')).toBeGreaterThan(1);
    expect(client.region('main').confirm).toEqual(confirm);
  });

  test.each([
    {
      name: '«Нет»',
      answer: undefined,
      reply: async (client: PageClient) => {
        client.decline('main');
      },
      read: 1,
    },
    {
      // Своё чтение ядра после записи и долг.
      name: '«Да» с удачей',
      answer: undefined,
      reply: async (client: PageClient) => {
        expect((await client.confirm('main')).kind).toBe('stayed');
      },
      read: 2,
    },
    {
      name: '«Да» с отказом',
      answer: forbidden,
      reply: async (client: PageClient) => {
        expect((await client.confirm('main')).kind).toBe('refused');
      },
      read: 1,
    },
    {
      name: 'выбор, снявший вопрос',
      answer: undefined,
      reply: async (client: PageClient) => {
        await client.local('main', 'toggle', { taskId: TASK_B });
      },
      read: 1,
    },
  ])('долг под вопросом отдан: $name', async ({ answer, reply, read }) => {
    const { client, end } = await asked(
      answer === undefined
        ? serving()
        : serving().answer('completeTasks', answer),
    );
    client.refresh();
    client.refresh();

    await reply(client);
    await end.flush();

    expect(client.region('main').confirm).toBeUndefined();
    expect(reads(end)).toBe(1 + read);
    if (answer !== undefined) {
      expect(client.region('main').note).toBe(ErrorText.of(denied).summary);
    }
  });

  test('действие в пути кончилось вопросом: вопрос стоит, «Да» исполняется', async () => {
    const { client, end } = await listed(serving());
    await client.local('main', 'toggle', { taskId: TASK_A });
    const pressing = client.submit('main', 'completeSelected', {});

    client.refresh();
    expect((await pressing).kind).toBe('confirm');
    await end.flush();

    expect(reads(end)).toBe(1);
    expect((await client.confirm('main')).kind).toBe('stayed');
    expect(reads(end, 'completeTasks')).toBe(1);
  });

  test('действие с операцией в пути: чтения нет до исхода, затем есть', async () => {
    const { client, end } = await listed(serving());
    end.hold('completeTask');
    const pressing = complete(client);
    await end.flush();

    client.refresh();
    await end.flush();
    expect(reads(end)).toBe(1);

    end.release('completeTask');
    await pressing;
    await end.flush();
    // Своё чтение ядра после записи и долг.
    expect(reads(end)).toBe(3);
  });

  test('долг и уход с экрана: следующее действие лишнего не читает', async () => {
    const { client, end } = await asked();
    client.refresh();
    await end.flush();
    const start = end.names().length;

    await client.route('/assigned');
    await client.route('/');
    await end.flush();
    // Сам переход: по чтению на открытый экран, долг не добавляет.
    expect(end.names().slice(start).sort()).toEqual([
      'listAssignedTasks',
      'listTasks',
    ]);
    const before = reads(end);
    await client.local('main', 'toggle', { taskId: TASK_A });
    await end.flush();

    expect(reads(end)).toBe(before);
  });

  test('долг и `attach`: область прочитана один раз', async () => {
    const { client, end } = await asked();
    client.refresh();
    end.drop();
    const next = nextEnd();

    await client.attach(next);
    await client.local('main', 'toggle', { taskId: TASK_A });
    await next.flush();

    expect(reads(next)).toBe(1);
  });

  test('`refresh`, пока область восстанавливается: после замены долга нет', async () => {
    const { client, end } = await listed(serving());
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    end.drop();
    const next = nextEnd().answer('completeTasks', ok({})).hold('listTasks');
    const attaching = client.attach(next);
    await next.flush();

    client.refresh();
    next.release('listTasks');
    await attaching;
    await next.flush();
    await client.local('main', 'toggle', { taskId: TASK_B });
    await next.flush();

    expect(reads(next)).toBe(1);
  });

  test('удачное «Проверить» снимает долг: следующее действие не читает', async () => {
    const { client, end } = await listed(
      serving().answer('createTask', silence),
    );
    await client.submit('main', 'create', { title: 'Яйца' });
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    expect(client.region('main').check).toBe(true);
    expect(client.region('main').confirm).toBeDefined();
    client.refresh();

    await client.check('main');
    await end.flush();
    const before = reads(end);
    await client.local('main', 'toggle', { taskId: TASK_B });
    await end.flush();

    expect(reads(end)).toBe(before);
  });

  test('долг и смена прав: область прочитана один раз', async () => {
    const { client, end } = await asked();
    client.refresh();

    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await end.flush();

    expect(reads(end)).toBe(2);
  });

  test('пять возвратов за одно висящее чтение — всего два', async () => {
    const { client, end } = await listed(serving());
    end.hold('listTasks');

    for (let turn = 0; turn < 5; turn += 1) {
      client.refresh();
      await end.flush();
    }
    end.release('listTasks');
    await end.flush();

    expect(reads(end)).toBe(3);
  });

  test.each([
    { name: 'те же данные — ушло', data: TASKS, kind: 'stayed', sent: 1 },
    { name: 'другие — не ушло', data: CHANGED, kind: 'stale', sent: 0 },
  ])('нажато во время чтения: $name', async ({ data, kind, sent }) => {
    const { client, end } = await listed(serving());
    end.answer('listTasks', ok(data)).hold('listTasks');
    client.refresh();

    const pressing = complete(client);
    await end.flush();
    expect(reads(end, 'completeTask')).toBe(0);
    end.release('listTasks');

    expect((await pressing).kind).toBe(kind);
    expect(reads(end, 'completeTask')).toBe(sent);
    if (kind === 'stale') {
      expect(client.region('main').note).toBe(
        about(COMPLETE, PAGE_NOTES.unsavedFresh),
      );
    }
  });

  test('чтение не ответило — прежний экран', async () => {
    const { client, end } = await listed(serving());
    const { view } = client.region('main');
    end.answer('listTasks', silence);

    client.refresh();
    await end.flush();

    expect(client.region('main').stale).toBe('behind');
    expect(client.region('main').view?.data).toEqual(view?.data);
  });

  test('«нет доступа» встаёт вместо экрана', async () => {
    const { client, end } = await listed(serving());
    end.answer('listTasks', forbidden);

    client.refresh();
    await end.flush();

    expect(client.region('main').view?.status).toBe('refused');
  });

  test('обрыв посреди чтения — прежний экран', async () => {
    const { client, end } = await listed(serving());
    const { view } = client.region('main');
    end.hold('listTasks');

    client.refresh();
    end.drop();
    await end.flush();

    expect(client.region('main')).toMatchObject({
      stale: 'offline',
      refreshing: false,
    });
    expect(client.region('main').view?.data).toEqual(view?.data);
  });

  /** Список, вместо которого встал отказ «нет доступа». */
  const shut = async () => {
    const t = await listed(serving());
    t.end.answer('listTasks', forbidden);
    t.client.refresh();
    await t.end.flush();
    expect(t.client.region('main').view?.status).toBe('refused');
    return t;
  };

  test('экран в отказе: доступ появился — открылся, чтение одно', async () => {
    const { client, end } = await shut();
    const before = reads(end);
    end.answer('listTasks', ok(TASKS));

    client.refresh();
    await end.flush();

    expect(client.region('main').view?.status).toBe('ready');
    expect(reads(end)).toBe(before + 1);
  });

  test.each([
    { name: 'тот же отказ', answer: forbidden },
    { name: 'сервис молчит', answer: silence },
  ])('экран в отказе, $name: вид прежний', async ({ answer }) => {
    const { client, end } = await shut();
    const shown = client.region('main');
    const before = reads(end);
    end.answer('listTasks', answer);

    client.refresh();
    await end.flush();

    expect(reads(end)).toBe(before + 1);
    expect(JSON.stringify(client.region('main'))).toBe(JSON.stringify(shown));
  });

  test('экран в отказе: пока чтение идёт, повторный вызов не читает', async () => {
    const { client, end } = await shut();
    const before = reads(end);
    end.hold('listTasks');

    client.refresh();
    await end.flush();
    client.refresh();
    end.release('listTasks');
    await end.flush();

    expect(reads(end)).toBe(before + 1);
  });

  test('экран в отказе: ушли во время чтения — прочитанное не встаёт', async () => {
    const { client, end } = await shut();
    end.answer('listTasks', ok(TASKS)).hold('listTasks');
    client.refresh();
    await end.flush();

    await client.route('/assigned');
    end.release('listTasks');
    await end.flush();

    expect(client.region('main').view?.address.screen).toBe(ASSIGNED.screen);
  });

  /** Чтение висит в линии, нажато, затем обнаружен обрыв. */
  const cut = async (press: (client: PageClient) => Promise<ActionOutcome>) => {
    const t = await listed(serving());
    t.end.hold('listTasks');
    t.client.refresh();
    const pressing = press(t.client);
    await t.end.flush();
    t.end.drop();
    expect(await pressing).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
    return t;
  };

  test('нажато во время чтения и обрыв: не ушло, «Не выполнено» переживает `attach`', async () => {
    const { client, end } = await cut(complete);
    const text = about(COMPLETE, PAGE_NOTES.skipped);
    expect(client.region('main').note).toBe(text);

    await client.attach(nextEnd());

    expect(reads(end, 'completeTask')).toBe(0);
    expect(client.region('main').note).toBe(text);
  });

  test.each([
    { name: 'с операцией', press: complete },
    {
      name: 'без операции',
      press: (client: PageClient) =>
        client.submit('main', 'open', { taskId: TASK_A }),
    },
  ])(
    'нажато во время чтения, связь вернулась другим человеком, $name: слов нет',
    async ({ press }) => {
      const { client, end } = await listed(serving());
      end.hold('listTasks');
      client.refresh();
      const pressing = press(client);
      await end.flush();
      end.drop();

      await client.attach(
        nextEnd({ ...CONTEXT, subject: { uuid: testUuid(9), roles: [] } }),
      );
      await pressing;

      expect(client.region('main').note).toBeUndefined();
    },
  );

  test('то же у действия без операции: слова прежние', async () => {
    const { client } = await cut((client) =>
      client.submit('main', 'open', { taskId: TASK_A }),
    );

    expect(client.region('main').note).toBe(PAGE_NOTES.unavailable);
  });
});
