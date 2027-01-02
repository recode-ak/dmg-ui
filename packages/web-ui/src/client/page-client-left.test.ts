import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  ErrorDef,
  ErrorText,
  err,
  ok,
  type SerializedResult,
} from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { type AppCodeLoaders, FORM_TEXTS } from 'dmg-ui';
import {
  ASSIGNED_ID,
  CARD_ID,
  ExamplePagesUiAppDef,
  exampleCodes,
  examplePagesRoutes,
  LIST_ID,
  TASK_A,
  TASK_B,
  TaskCardScreenDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import * as v from 'valibot';
import { ManualPageClock, MemoryPageHistory } from '../../testing';
import type {
  ClientMessage as ClientMsg,
  ServerMessage as ServerMsg,
} from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import { PageClient, type PagePlacement } from './page-client';
import { LEFT_NOTES, PAGE_NOTES } from './page-client.const';
import type { PageHistoryPort } from './page-history.types';
import { PageLeftActs } from './page-left-acts';
import { lasting, PageWords } from './page-words';

// Действие с ушедшего экрана: отрабатывает, как если бы человек остался, а о
// несделанном сказано — на своём экране, если он на странице, иначе в
// `leftActs()`. Сервер — заглушка конца провода с удержанием ответов.

const SUBJECT_ID = testUuid(1);
const AT = Date.UTC(2026, 0, 1);
const stateOf = (uuid: string, title: string) => ({
  uuid,
  createdAt: AT,
  updatedAt: AT,
  version: 1,
  ownerId: SUBJECT_ID,
  title,
  status: 'open' as const,
});
const TASKS = [stateOf(TASK_A, 'Хлеб'), stateOf(TASK_B, 'Молоко')];
const CHANGED = [stateOf(TASK_A, 'Батон'), stateOf(TASK_B, 'Молоко')];
const LIST = { screen: LIST_ID, params: { page: 0 } };

const CONTEXT = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
  subject: { uuid: SUBJECT_ID, roles: [] as string[] },
};
const { subject: _, ...GUEST } = CONTEXT;
type Context = typeof GUEST & { subject?: typeof CONTEXT.subject };
const OTHER: Context = {
  ...CONTEXT,
  subject: { uuid: testUuid(2), roles: [] },
};
const PROMOTED: Context = {
  ...CONTEXT,
  subject: { uuid: SUBJECT_ID, roles: ['admin'] },
};

const SubjectWire = v.strictObject({
  uuid: v.string(),
  roles: v.array(v.string()),
});

const reviveSubject = (raw: unknown) => {
  const wire = v.parse(SubjectWire, raw);
  return {
    uuid: wire.uuid,
    hasRole: (role: string) => wire.roles.includes(role),
  };
};

const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'canManageAll',
  denyMessage: 'Выполнять задачи может только владелец.',
});
const denied = err(ErrorDef.serialize(DENIED));
const silence = err(
  ErrorDef.serialize(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' })),
);

const COMMANDS = ['createTask', 'completeTask', 'completeTasks', 'assignTask'];

/** Конец провода: ответы по имени UC, удержание, сигналы и обрыв. */
class StubEnd implements ClientEnd {
  readonly sent: ClientMsg[] = [];
  private broken = false;
  private readonly handlers: ((message: ServerMsg) => Promise<void> | void)[] =
    [];
  private readonly breakHandlers: ((error: Error) => void)[] = [];
  private readonly answers = new Map<string, SerializedResult>([
    ['listTasks', ok(TASKS)],
    ['listAssignedTasks', ok([])],
    ['completeTask', ok({})],
    ['completeTasks', ok({})],
    ['createTask', ok({ taskId: TASK_A })],
  ]);
  private readonly held = new Map<string, (() => void)[]>();

  constructor(readonly context: Context = CONTEXT) {}

  answer(uc: string, result: SerializedResult): this {
    this.answers.set(uc, result);
    return this;
  }

  hold(uc: string): this {
    this.held.set(uc, []);
    return this;
  }

  release(uc: string): void {
    const queue = this.held.get(uc) ?? [];
    this.held.delete(uc);
    for (const reply of queue) reply();
  }

  /** Один придержанный ответ; следующие по-прежнему держатся. */
  releaseOne(uc: string): void {
    this.held.get(uc)?.shift()?.();
  }

  /** Последний придержанный ответ — раньше прежних. */
  releaseLast(uc: string): void {
    this.held.get(uc)?.pop()?.();
  }

  onMessage(handler: (message: ServerMsg) => Promise<void> | void): void {
    this.handlers.push(handler);
  }

  onBreak(handler: (error: Error) => void): void {
    this.breakHandlers.push(handler);
  }

  drop(): void {
    if (this.broken) return;
    this.broken = true;
    for (const handler of this.breakHandlers) handler(new Error('обрыв'));
  }

  close(): void {
    this.drop();
  }

  send(message: ClientMsg): void {
    if (this.broken) return;
    this.sent.push(message);
    if (message.kind !== 'call') return;
    const result = this.answers.get(message.call.uc);
    if (result === undefined) {
      throw new Error(`StubEnd: нет ответа на ${message.call.uc}`);
    }
    const reply = () => this.emit({ kind: 'result', id: message.id, result });
    const queue = this.held.get(message.call.uc);
    if (queue === undefined) Promise.resolve().then(reply);
    else queue.push(reply);
  }

  emit(message: ServerMsg): void {
    for (const handler of this.handlers) handler(message);
  }

  commands(): string[] {
    return this.sent.flatMap((m) =>
      m.kind === 'call' && COMMANDS.includes(m.call.uc) ? [m.call.uc] : [],
    );
  }

  /** Открытые подписки: адреса экранов. */
  watching(): string[] {
    const open = new Map<string, string>();
    for (const m of this.sent) {
      if (m.kind === 'watch') open.set(m.watch, m.address.screen);
      if (m.kind === 'unwatch') open.delete(m.watch);
    }
    return [...open.values()];
  }

  /** Чтение списка по сигналу его последней подписки. */
  signal(eventId = 'e-1'): void {
    const watch = this.sent.findLast(
      (m) => m.kind === 'watch' && m.address.screen === LIST_ID,
    );
    this.emit({
      kind: 'signal',
      watch: watch?.kind === 'watch' ? watch.watch : '',
      signal: {
        event: 'todo/taskCreated',
        eventId,
        trace: { cause: { kind: 'event', eventId }, correlationId: eventId },
      },
    });
  }

  async flush(): Promise<void> {
    for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
  }
}

const tab = async (
  end = new StubEnd(),
  options: {
    placements?: readonly PagePlacement[];
    history?: PageHistoryPort;
    codes?: AppCodeLoaders;
    faults?: (fault: unknown) => void;
  } = {},
) => {
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end,
    observer: new MemoryUiObserver(),
    clock: new ManualPageClock(),
    reviveSubject,
    ...options,
  });
  if (options.history === undefined) await client.route('/');
  else await client.boot();
  return { client, end };
};

const complete = (client: PageClient, taskId = TASK_A) =>
  client.submitInput(
    'main',
    'complete',
    { taskId },
    client.region('main').view?.revision ?? 0,
  );

const leave = (client: PageClient) => client.route('/assigned');

const left = (client: PageClient) => client.leftActs().get();
const texts = (client: PageClient) => left(client).map((act) => act.text);

const only = (client: PageClient) => {
  const [act, ...rest] = left(client);
  if (act === undefined || rest.length > 0) {
    throw new Error(`ждали одну запись, а их ${left(client).length}`);
  }
  return act;
};

const note = (client: PageClient, region: 'main' | 'modal' = 'main') =>
  client.region(region).note;
const DONE_LABEL = '✅ Выполнить — Хлеб';
const CHANGED_TEXT = 'Не выполнено: там уже что-то изменилось';

/** Отказ «Выполнить» после ухода — одна запись в `leftActs()`. */
const refused = async (end = new StubEnd()) => {
  const t = await tab(end.answer('completeTask', denied));
  const done = complete(t.client);
  await leave(t.client);
  await done;
  await t.end.flush();
  return t;
};

describe('PageClient — нажал и ушёл: действие отрабатывает', () => {
  /** Чтение по сигналу не ответило: экран несвежий. */
  const behind = async () => {
    const t = await tab();
    t.end.answer('listTasks', silence);
    t.end.signal();
    await t.end.flush();
    expect(t.client.region('main').view?.behind).toBeDefined();
    return t;
  };

  test('несвежий экран, данные те же — действие уходит, сказать нечего', async () => {
    const { client, end } = await behind();
    end.answer('listTasks', ok(TASKS));

    const done = complete(client);
    await leave(client);
    await done;
    await end.flush();

    expect(end.commands()).toEqual(['completeTask']);
    expect(left(client)).toEqual([]);
  });

  test('несвежий экран, данные другие — вызова нет, сказано какое действие и где', async () => {
    const { client, end } = await behind();
    end.answer('listTasks', ok(CHANGED));

    const done = complete(client);
    await leave(client);
    await done;
    await end.flush();

    expect(end.commands()).toEqual([]);
    expect(only(client)).toEqual({
      region: 'main',
      address: LIST,
      screen: 'Мои задачи',
      action: DONE_LABEL,
      text: CHANGED_TEXT,
    });
  });

  test('первому отказано — второе уходит', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied),
    );

    const first = complete(client, TASK_A);
    const second = complete(client, TASK_B);
    await leave(client);
    await Promise.all([first, second]);
    await end.flush();

    expect(end.commands()).toEqual(['completeTask', 'completeTask']);
    // Две строки — два дела: по полоске на каждое.
    const text = `Не выполнено. ${ErrorText.of(DENIED).summary}`;
    expect(texts(client)).toEqual([text, text]);
  });

  test('первое удалось — второе не уходит и сказано', async () => {
    const { client, end } = await tab();

    const first = complete(client, TASK_A);
    const second = complete(client, TASK_B);
    await leave(client);
    await Promise.all([first, second]);
    await end.flush();

    expect(end.commands()).toEqual(['completeTask']);
    expect(texts(client)).toEqual([CHANGED_TEXT]);
  });

  test('одинаковых два — одна строка', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied).hold('completeTask'),
    );
    const first = complete(client);
    await leave(client);
    await client.route('/');
    const second = complete(client);
    await leave(client);
    end.release('completeTask');
    await Promise.all([first, second]);
    await end.flush();

    expect(left(client)).toHaveLength(1);
  });

  test('успех после ухода — ни записи, ни заметок', async () => {
    const { client, end } = await tab();

    const done = complete(client);
    await leave(client);
    await done;
    await client.route('/');
    await end.flush();

    expect(left(client)).toEqual([]);
    expect(client.region('main').note).toBeUndefined();
  });

  test('действие без операции — молчим', async () => {
    const { client, end } = await tab();

    const first = complete(client);
    const second = client.submit('main', 'open', { taskId: TASK_B });
    await leave(client);
    await Promise.all([first, second]);
    await end.flush();

    expect((await second).kind).toBe('stale');
    expect(left(client)).toEqual([]);
  });

  test('вопрос и замечания формы — не выполнено', async () => {
    const { client, end } = await tab();
    await client.local('main', 'toggle', { taskId: TASK_A });

    const asked = client.submit('main', 'completeSelected', {});
    const rejected = client.submit('main', 'create', { title: '' });
    await leave(client);
    await Promise.all([asked, rejected]);
    await end.flush();

    expect(texts(client)).toEqual([
      'Не выполнено: нужно подтвердить',
      'Не выполнено: проверь поля',
    ]);
    expect(end.commands()).toEqual([]);
  });
});

describe('PageClient — нажатие во время чтения по сигналу', () => {
  /** Чтение по сигналу в пути, и в это время нажато «Выполнить» и человек ушёл. */
  const pressed = async (read: SerializedResult) => {
    const t = await tab();
    t.end.answer('listTasks', read).hold('listTasks');
    t.end.signal();
    await t.end.flush();
    expect(t.client.region('main').refreshing).toBe(true);
    const done = complete(t.client);
    await leave(t.client);
    await t.end.flush();
    expect(t.end.commands()).toEqual([]);
    t.end.release('listTasks');
    await done;
    await t.end.flush();
    return t;
  };

  test('данные те же — один вызов, сказать нечего', async () => {
    const { client, end } = await pressed(ok(TASKS));

    expect(end.commands()).toEqual(['completeTask']);
    expect(left(client)).toEqual([]);
  });

  test('данные другие — вызова нет, «данные изменились»', async () => {
    const { client, end } = await pressed(ok(CHANGED));

    expect(end.commands()).toEqual([]);
    expect(texts(client)).toEqual([CHANGED_TEXT]);
  });
});

describe('PageClient — нажал и ушёл: где сказано', () => {
  test('«Открыть» показывает экран со словами и снимает запись', async () => {
    const { client } = await refused();

    await client.openLeft(only(client));

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(client.region('main').note).toBe(
      `«${DONE_LABEL}». Не выполнено. ${ErrorText.of(DENIED).summary}`,
    );
    expect(left(client)).toEqual([]);
  });

  test('сомнение после ухода: пришёл любым путём — «Проверить», «Скрыть» просто убирает', async () => {
    const silent = () => new StubEnd().answer('completeTask', silence);
    const hidden = await refused();
    hidden.client.forgetLeft(only(hidden.client));
    expect(left(hidden.client)).toEqual([]);

    const back = await tab(silent(), { history: new MemoryPageHistory() });
    const done = complete(back.client);
    await leave(back.client);
    await done;
    await back.end.flush();
    expect(only(back.client).text).toContain(FORM_TEXTS.unsure);

    const other = await tab(silent());
    const sent = complete(other.client);
    await leave(other.client);
    await sent;
    await other.client.route('/');

    expect(other.client.region('main').check).toBe(true);
    expect(left(other.client)).toEqual([]);
  });

  test('«Назад» на свой экран переносит слова в область', async () => {
    const history = new MemoryPageHistory();
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
      { history },
    );
    const done = complete(client);
    await leave(client);
    await done;
    await end.flush();

    await history.back();
    await end.flush();

    expect(client.region('main').check).toBe(true);
    expect(left(client)).toEqual([]);
  });

  test('восстановление из снимка тоже забирает слова', async () => {
    const { client, end } = await refused();

    await client.resume({ main: { address: LIST, revision: 1 } });
    await end.flush();

    expect(client.region('main').note).toContain(`«${DONE_LABEL}».`);
    expect(left(client)).toEqual([]);
  });

  test('вернулся до исхода — слова в области, записи нет', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied).hold('completeTask'),
    );
    const done = complete(client);
    await leave(client);
    await client.route('/');

    end.release('completeTask');
    await done;
    await end.flush();

    expect(client.region('main').note).toContain(
      `«${DONE_LABEL}». Не выполнено. `,
    );
    expect(left(client)).toEqual([]);
  });

  test('два сомнения с покинутого экрана — слова те же, что и без ухода', async () => {
    const superseded = err(
      ErrorDef.serialize(
        CoreErrors.REQUEST_CONFLICT.make({
          requestId: 'draft-1',
          reason: 'input',
        }),
      ),
    );
    const noteOf = async (away: boolean) => {
      const { client, end } = await tab(
        new StubEnd()
          .answer('completeTask', silence)
          .answer('createTask', superseded),
      );
      const sent = [
        complete(client),
        client.submit('main', 'create', { title: 'Яйца' }),
      ];
      if (away) await leave(client);
      await Promise.all(sent);
      await end.flush();
      if (away) await client.route('/');
      return client.region('main').note;
    };

    expect(await noteOf(true)).toBe(await noteOf(false));
  });

  test('окно закрыто во время вызова — запись окна, «Открыть» вернёт карточку с «Проверить»', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence).hold('completeTask'),
      { placements: [{ screen: TaskCardScreenDef, region: 'modal' }] },
    );
    await client.submit('main', 'open', { taskId: TASK_B });
    const done = client.submit('modal', 'complete', {});
    await end.flush();

    client.close('modal');
    end.release('completeTask');
    await done;
    await end.flush();
    expect(only(client).region).toBe('modal');

    await client.openLeft(only(client));
    await end.flush();

    expect(client.region('modal').view?.screen).toBe(CARD_ID);
    expect(client.region('modal').check).toBe(true);
  });
});

describe('PageClient — нажал и ушёл: свой переход экрана очередь не тянет', () => {
  const cases = [
    { name: 'exited', first: 'create', input: { title: 'Яйца' } },
    { name: 'moved в ту же область', first: 'jumpTo', input: { part: 2 } },
  ];

  for (const { name, first, input } of cases) {
    test(`${name}: второе не начинается, после ухода сказано «Не выполнено»`, async () => {
      const { client, end } = await tab();

      const one = client.submit('main', first, input);
      const two = complete(client);
      await leave(client);
      await Promise.all([one, two]);
      await end.flush();

      expect(end.commands()).not.toContain('completeTask');
      expect(texts(client)).toEqual(['Не выполнено']);
    });
  }

  test('exited без ухода: второе не начинается, сказано в области', async () => {
    const { client, end } = await tab();

    const one = client.submit('main', 'create', { title: 'Яйца' });
    const two = complete(client);
    await Promise.all([one, two]);
    await end.flush();

    expect(end.commands()).toEqual(['createTask']);
    expect(client.region('main').note).toContain(
      `«${DONE_LABEL}». Не выполнено`,
    );
    expect(left(client)).toEqual([]);
  });

  test('moved без ухода: второе не начинается, прежний экран ушёл — запись', async () => {
    const { client, end } = await tab();

    const one = client.submit('main', 'jumpTo', { part: 2 });
    const two = complete(client);
    await Promise.all([one, two]);
    await end.flush();

    expect(end.commands()).toEqual([]);
    expect(texts(client)).toEqual(['Не выполнено']);
  });

  test('выход «назад», второе за ним — запись есть и после перехода', async () => {
    const history = new MemoryPageHistory('/', null, 'deferred');
    const { client, end } = await tab(new StubEnd(), { history });
    await client.route('/assigned');

    const one = client.submit('main', 'close', {});
    const two = client.submit('main', 'completeSelected', {});
    await Promise.all([one, two]);
    await end.flush();
    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(only(client).text).toBe('Не выполнено');

    await history.release();
    await end.flush();

    expect(client.region('main').view?.screen).toBe(LIST_ID);
    expect(only(client).text).toBe('Не выполнено');
  });
});

describe('PageClient — нажал и ушёл: обрыв и чужой', () => {
  test('обрыв: отправленное могло записаться, очередь не уходит и по новому соединению', async () => {
    const { client, end } = await tab(new StubEnd().hold('completeTask'));
    const first = complete(client, TASK_A);
    const second = complete(client, TASK_B);
    await leave(client);

    end.drop();
    const next = new StubEnd();
    await client.attach(next);
    await Promise.all([first, second]);
    await next.flush();

    expect(next.commands()).toEqual([]);
    expect(texts(client)).toEqual([PAGE_NOTES.unconfirmed, 'Не выполнено']);
  });

  test('другой человек на новом соединении: ни старого, ни опоздавшего', async () => {
    const { client, end } = await refused();
    end.hold('completeTask');
    await client.route('/');
    const done = complete(client);
    await leave(client);
    expect(end.commands()).toHaveLength(2);

    const next = new StubEnd(OTHER);
    await client.attach(next);
    await done;
    await next.flush();

    expect(left(client)).toEqual([]);
  });

  test('другой человек на новом соединении — список пуст', async () => {
    const { client } = await refused();

    await client.attach(new StubEnd(OTHER));

    expect(left(client)).toEqual([]);
  });

  test('вход кончился и вернулся тот же — список цел', async () => {
    const { client, end } = await refused();

    end.emit({ kind: 'context', context: GUEST });
    await end.flush();
    await client.attach(new StubEnd());

    expect(left(client)).toHaveLength(1);
  });

  test('сменились роли того же человека — список цел', async () => {
    const { client, end } = await refused();

    end.emit({ kind: 'context', context: PROMOTED });
    await end.flush();
    await client.attach(new StubEnd(PROMOTED));

    expect(left(client)).toHaveLength(1);
  });

  test('гость нажал, ушёл и вошёл — его поздний исход сказан', async () => {
    const { client, end } = await tab(
      new StubEnd(GUEST).answer('completeTask', denied).hold('completeTask'),
    );
    const done = complete(client);
    await leave(client);
    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();

    end.release('completeTask');
    await done;
    await end.flush();

    expect(left(client)).toHaveLength(1);
  });

  test('был гость, пришёл человек — список пуст', async () => {
    const { client, end } = await refused(new StubEnd(GUEST));
    expect(left(client)).toHaveLength(1);

    end.emit({ kind: 'context', context: CONTEXT });
    await end.flush();

    expect(left(client)).toEqual([]);
  });
});

describe('PageClient — нажал и ушёл: подписки', () => {
  test('без начатых действий подписка снята сразу', async () => {
    const { client, end } = await tab();

    const going = leave(client);

    expect(end.watching()).not.toContain(LIST_ID);
    await going;
  });

  test('с начатым — после исхода', async () => {
    const { client, end } = await tab(new StubEnd().hold('completeTask'));
    const done = complete(client);

    await leave(client);
    expect(end.watching()).toContain(LIST_ID);

    end.release('completeTask');
    await done;
    await end.flush();
    expect(end.watching()).toEqual([ASSIGNED_ID]);
  });

  test('пять уходов подряд — открыта одна подписка', async () => {
    const { client, end } = await tab();

    for (let turn = 0; turn < 5; turn += 1) {
      await leave(client);
      await client.route('/');
    }

    expect(end.watching()).toEqual([LIST_ID]);
  });
});

const reads = (end: StubEnd): number =>
  end.sent.filter((m) => m.kind === 'call' && m.call.uc === 'listTasks').length;

const shownData = (client: PageClient) =>
  JSON.stringify(client.region('main').view?.data);

describe('PageClient — нажал, ушёл и вернулся: слова — вставшему экрану', () => {
  /** Отказ приходит, пока вернувшийся экран читается. */
  const refusedWhileReading = async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied).hold('completeTask'),
    );
    const done = complete(client);
    await leave(client);
    end.hold('listTasks');
    const back = client.route('/');
    await end.flush();
    expect(client.region('main').status).toBe('loading');
    end.release('completeTask');
    await done;
    await end.flush();
    return { client, end, back };
  };

  test('отказ, пока экран читается, — слова на вставшем экране', async () => {
    const { client, end, back } = await refusedWhileReading();

    end.release('listTasks');
    await back;
    await end.flush();

    expect(client.region('main').note).toContain('Не выполнено');
    expect(left(client)).toEqual([]);
  });

  test('отказ, пока экран читается, и снова ушёл — сказано строкой', async () => {
    const { client, end, back } = await refusedWhileReading();

    await leave(client);
    end.release('listTasks');
    await back;
    await end.flush();

    expect(client.region('main').note).toBeUndefined();
    expect(texts(client)).toHaveLength(1);
  });

  test('«Открыть» без связи и уход — строка на месте', async () => {
    const { client, end } = await refused();
    end.drop();

    const opening = client.openLeft(only(client));
    const leaving = leave(client);
    await client.attach(new StubEnd());
    await Promise.all([opening, leaving]);

    expect(texts(client)).toHaveLength(1);
  });

  test('открытие отказало — строка на месте', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const load = codes.screen.bind(codes);
    let broken = false;
    codes.screen = (def) =>
      broken && def === TaskListScreenDef
        ? Promise.reject(new Error('код не приехал'))
        : load(def);
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied),
      { codes },
    );
    const done = complete(client);
    await leave(client);
    await done;
    await end.flush();

    broken = true;
    await expect(client.openLeft(only(client))).rejects.toThrow(
      'код не приехал',
    );

    expect(texts(client)).toHaveLength(1);
  });
});

describe('PageClient — нажал, ушёл и вернулся: удалось — экран перечитан', () => {
  /** «Выполнить» в пути, человек ушёл в `/assigned`. */
  const gone = async () => {
    const t = await tab(new StubEnd().hold('completeTask'));
    const done = complete(t.client);
    await leave(t.client);
    return { ...t, done };
  };

  /** Ушёл и вернулся: экран прочитан до исхода. */
  const returned = async () => {
    const t = await gone();
    await t.client.route('/');
    await t.end.flush();
    return t;
  };

  const succeed = async (end: StubEnd, done: Promise<unknown>) => {
    end.release('completeTask');
    await done;
    await end.flush();
  };

  test('экран стоит другим экземпляром — данные свежие', async () => {
    const { client, end, done } = await returned();
    end.answer('listTasks', ok(CHANGED));

    await succeed(end, done);

    expect(shownData(client)).toContain('Батон');
    expect(client.region('main').refreshing).toBe(false);
    expect(client.region('main').note).toBeUndefined();
  });

  test('экран ещё читается — перечитан, когда встал', async () => {
    const { client, end, done } = await gone();
    end.hold('listTasks');
    const back = client.route('/');
    await end.flush();
    // Ответ чтения, уже посланного, — данные до записи.
    end.answer('listTasks', ok(CHANGED));
    end.release('completeTask');
    await end.flush();
    // Ушедший экземпляр дочитал раньше показанного: действие кончилось.
    end.releaseLast('listTasks');
    await done;
    await end.flush();
    expect(client.region('main').status).toBe('loading');

    end.release('listTasks');
    await back;
    await end.flush();

    expect(shownData(client)).toContain('Батон');
  });

  test('пока перечитывается, нажатие сверяется с прочитанным', async () => {
    const { client, end, done } = await returned();
    end.answer('listTasks', ok(CHANGED)).hold('listTasks');
    end.release('completeTask');
    await end.flush();
    // Ушедший экземпляр дочитал своё — следом читает показанный.
    end.releaseOne('listTasks');
    await done;
    await end.flush();
    expect(client.region('main').refreshing).toBe(true);

    const again = complete(client);
    end.release('listTasks');

    expect((await again).kind).toBe('stale');
    expect(end.commands()).toEqual(['completeTask']);
  });

  test('чтение молчит — прежний экран на месте, помечен несвежим', async () => {
    const { client, end, done } = await returned();
    end.answer('listTasks', silence);

    await succeed(end, done);

    expect(client.region('main')).toMatchObject({
      status: 'ready',
      stale: 'behind',
    });
    expect(shownData(client)).toContain('Хлеб');
  });

  test('область занята другим экраном — лишнего чтения нет', async () => {
    const { end, done } = await gone();
    const before = reads(end);

    await succeed(end, done);

    // Одно чтение — ушедшего экземпляра после своего действия.
    expect(reads(end)).toBe(before + 1);
  });

  test('связи нет — ни чтения, ни броска', async () => {
    const faults: unknown[] = [];
    const { client, end } = await tab(new StubEnd().hold('completeTask'), {
      faults: (fault) => faults.push(fault),
    });
    const done = complete(client);
    await leave(client);
    await client.route('/');
    await end.flush();
    const before = reads(end);

    // Ответ и обрыв одним ходом: исход разбирается уже без связи.
    end.release('completeTask');
    end.drop();
    await done;
    await end.flush();

    expect(reads(end)).toBe(before);
    // Одна запись — от ушедшего экземпляра, дочитывающего своё; показанный
    // без связи не читает.
    expect(faults).toHaveLength(1);
  });
});

describe('PageClient — нажал и закрыл область', () => {
  test('закрыл side: начатое в очереди отрабатывает', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied).hold('completeTask'),
      { placements: [{ screen: TaskListScreenDef, region: 'side' }] },
    );
    await leave(client);
    await client.openLink(LIST);
    const press = (taskId: string) =>
      client.submitInput(
        'side',
        'complete',
        { taskId },
        client.region('side').view?.revision ?? 0,
      );
    const sent = [press(TASK_A), press(TASK_B)];

    client.close('side');
    end.release('completeTask');
    await Promise.all(sent);
    await end.flush();

    expect(end.commands()).toEqual(['completeTask', 'completeTask']);
    expect(left(client).map((act) => [act.region, act.action])).toEqual([
      ['side', '✅ Выполнить — Хлеб'],
      ['side', '✅ Выполнить — Молоко'],
    ]);
  });
});

describe('PageClient — нажал и ушёл: полоска называет строку', () => {
  const silence = new StubEnd().answer(
    'completeTask',
    err(
      ErrorDef.serialize(
        CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
      ),
    ),
  );

  test('неизвестный исход: имя в записи, в тексте его нет; вернулся — имя в заметке раз', async () => {
    const { client, end } = await tab(silence);
    const done = complete(client);
    await leave(client);
    await done;
    await end.flush();

    expect(client.leftActs().get()).toMatchObject([
      { action: '✅ Выполнить — Хлеб' },
    ]);
    expect(texts(client)[0]).not.toContain('Хлеб');

    await client.route('/');

    expect(client.region('main').note?.split('Хлеб')).toHaveLength(2);
  });
});

describe('PageClient — сомнение было сказано до ухода', () => {
  const ASK = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;
  const CARD: { readonly placements: readonly PagePlacement[] } = {
    placements: [{ screen: TaskCardScreenDef, region: 'modal' }],
  };
  /** «Выполнить» в списке без ответа: сомнение стоит в `main`. */
  const doubtful = async (
    end = new StubEnd(),
    options: Parameters<typeof tab>[1] = {},
  ) => {
    const t = await tab(end.answer('completeTask', silence), options);
    await complete(t.client);
    await t.end.flush();
    expect(note(t.client)).toContain(ASK);
    return t;
  };

  /** Карточка открыта из строки списка, «Выполнить» в ней без ответа. */
  const doubtfulCard = async (taskId = TASK_B) => {
    const t = await tab(new StubEnd().answer('completeTask', silence), CARD);
    await t.client.submit('main', 'open', { taskId });
    await t.client.submit('modal', 'complete', {});
    await t.end.flush();
    expect(note(t.client, 'modal')).toContain(ASK);
    return t;
  };

  test('закрыл карточку без связи — строка с «пока неизвестно»; связь вернулась — «Проверь»', async () => {
    const { client, end } = await tab(new StubEnd().hold('completeTask'), CARD);
    await client.submit('main', 'open', { taskId: TASK_B });
    const done = client.submit('modal', 'complete', {});
    await end.flush();
    end.drop();
    await done;
    await end.flush();

    client.close('modal');

    expect(only(client)).toMatchObject({
      region: 'modal',
      text: PAGE_NOTES.interruptedAct,
    });
    const next = new StubEnd();
    await client.attach(next);
    await next.flush();
    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);

    // Второй обрыв слов не меняет.
    next.drop();
    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);
  });

  test('ушёл в другой раздел — строка есть', async () => {
    const { client, end } = await doubtful();

    await leave(client);
    await end.flush();

    expect(only(client)).toEqual({
      region: 'main',
      address: LIST,
      screen: 'Мои задачи',
      action: DONE_LABEL,
      text: expect.stringContaining(ASK),
    });
  });

  test('«Назад» с экрана с сомнением — строка есть', async () => {
    const history = new MemoryPageHistory();
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
      { history },
    );
    await leave(client);
    await client.route('/');
    await complete(client);
    await end.flush();

    await history.back();
    await end.flush();

    expect(client.region('main').view?.screen).toBe(ASSIGNED_ID);
    expect(only(client).text).toContain(ASK);
  });

  test('вернулся на адрес — слова и «Проверить» в области, строки нет', async () => {
    const { client, end } = await doubtful();
    await leave(client);

    await client.openLeft(only(client));
    await end.flush();

    expect(note(client)).toContain(`«${DONE_LABEL}». `);
    expect(client.region('main').check).toBe(true);
    expect(left(client)).toEqual([]);
  });

  test('проверил и ушёл — строки нет', async () => {
    const { client, end } = await doubtful();
    await client.check('main');
    await end.flush();

    await leave(client);

    expect(left(client)).toEqual([]);
  });

  test('проверка не удалась — строка есть', async () => {
    const { client, end } = await doubtful();
    end.answer('listTasks', silence);
    await client.check('main');
    await end.flush();

    await leave(client);

    expect(only(client).text).toContain(PAGE_NOTES.unchecked);
  });

  test('нажал «Проверить» и ушёл не дождавшись — строка есть', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');
    const checking = client.check('main');
    await end.flush();

    await leave(client);

    expect(only(client).text).toContain(ASK);
    end.release('listTasks');
    await checking;
  });

  test('отказ без сомнения уходит с экраном', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', denied),
    );
    await complete(client);
    await end.flush();
    expect(note(client)).toBe(ErrorText.of(DENIED).summary);

    await leave(client);

    expect(left(client)).toEqual([]);
  });

  test('тот же адрес открыт заново — пока читается, строка; прочитан — слова в области', async () => {
    const { client, end } = await doubtful();
    end.hold('listTasks');
    const back = client.route('/');
    await end.flush();

    expect(only(client).text).toContain(ASK);
    expect(note(client)).toBeUndefined();

    end.release('listTasks');
    await back;
    await end.flush();

    expect(note(client)).toContain(`«${DONE_LABEL}». `);
    expect(client.region('main').check).toBe(true);
    expect(left(client)).toEqual([]);
  });

  test('тот же адрес, а код экрана не приехал — строка на месте', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const load = codes.screen.bind(codes);
    let broken = false;
    codes.screen = (def) =>
      broken && def === TaskListScreenDef
        ? Promise.reject(new Error('код не приехал'))
        : load(def);
    const { client } = await doubtful(new StubEnd(), { codes });

    broken = true;
    await expect(client.route('/')).rejects.toThrow('код не приехал');

    expect(only(client).text).toContain(ASK);
    expect(note(client) ?? '').not.toContain(FORM_TEXTS.unsure);
  });

  test('связь вернулась, область ещё читается, закрыл — в строке «Проверь», а не «пока неизвестно»', async () => {
    const { client, end } = await tab(new StubEnd().hold('completeTask'), CARD);
    await client.submit('main', 'open', { taskId: TASK_B });
    const done = client.submit('modal', 'complete', {});
    await end.flush();
    end.drop();
    await done;
    await end.flush();
    const next = new StubEnd().hold('listTasks');
    const attaching = client.attach(next);
    await next.flush();

    client.close('modal');

    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);
    next.release('listTasks');
    await attaching;
    await next.flush();
    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);
  });

  test('отказ чтения, начатого раньше сомнения, его не закрывает', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence).hold('completeTask'),
    );
    const done = complete(client);
    await end.flush();
    await leave(client);
    end.answer('listTasks', denied).hold('listTasks');
    const back = client.route('/');
    await end.flush();
    end.release('completeTask');
    await done;
    await end.flush();

    end.release('listTasks');
    await back;
    await end.flush();

    expect(note(client)).toContain(PAGE_NOTES.unconfirmed);
    expect(left(client)).toEqual([]);
  });

  test('«Скрыть» убирает одно дело, другое того же экрана на месте', async () => {
    const { client, end } = await doubtful();
    await complete(client, TASK_B);
    await end.flush();
    await leave(client);
    const [first, second] = left(client);
    if (first === undefined) throw new Error('ждали две строки');

    client.forgetLeft(first);

    expect(left(client)).toEqual(second === undefined ? [] : [second]);
    expect(only(client).action).toBe('✅ Выполнить — Молоко');
  });

  test('исход после обрыва у ушедшего экрана — словами без связи', async () => {
    const { client, end } = await tab(new StubEnd().hold('completeTask'));
    const done = complete(client);
    await end.flush();
    await leave(client);

    end.drop();
    await done;
    await end.flush();

    expect(only(client).text).toBe(PAGE_NOTES.interruptedAct);
  });

  test('экран встал, а связи уже нет: после возврата сомнение — о прошлом', async () => {
    const running = CoreErrors.REQUEST_CONFLICT.make({
      requestId: 'draft-1',
      reason: 'in_progress',
    });
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', err(ErrorDef.serialize(running))),
    );
    await complete(client);
    await end.flush();
    await leave(client);
    expect(only(client).text).toContain(FORM_TEXTS.stillRunning);
    end.hold('listTasks');
    const back = client.route('/');
    await end.flush();

    // Ответ дошёл, и связь пропала раньше, чем экран встал в область.
    end.release('listTasks');
    end.drop();
    await back;
    await end.flush();
    expect(client.region('main').view?.status).toBe('ready');
    const next = new StubEnd();
    await client.attach(next);
    await next.flush();

    expect(note(client)).toContain(PAGE_NOTES.unconfirmed);
    expect(note(client)).not.toContain(FORM_TEXTS.stillRunning);
  });

  test.each([
    ['удался', ok({}), []],
    ['неизвестен', silence, [ASK]],
    ['отказано', denied, ['Не выполнено', PAGE_NOTES.earlierPress]],
  ] as const)(
    'повтор в пути, ушёл, исход %s — не больше одной строки',
    async (_, result, said) => {
      const { client, end } = await doubtful();
      end.answer('completeTask', result).hold('completeTask');
      const again = complete(client);
      await end.flush();
      await leave(client);
      expect(left(client)).toHaveLength(1);

      end.release('completeTask');
      await again;
      await end.flush();

      expect(left(client)).toHaveLength(said.length === 0 ? 0 : 1);
      for (const part of said) expect(only(client).text).toContain(part);
    },
  );

  test('вернулся до исхода повтора, он удался — сомнения нет', async () => {
    const { client, end } = await doubtful();
    end.answer('completeTask', ok({})).hold('completeTask');
    const again = complete(client);
    await end.flush();
    await leave(client);
    await client.route('/');

    end.release('completeTask');
    await again;
    await end.flush();

    expect(note(client)).toBeUndefined();
    expect(client.region('main').check).toBeFalsy();
    expect(left(client)).toEqual([]);
  });

  test.each([
    [
      'неизвестен — о деле сказано раз',
      silence,
      [ASK],
      [PAGE_NOTES.earlierPress],
    ],
    ['отказано — о первом сказано', denied, [PAGE_NOTES.earlierPress], []],
  ] as const)(
    'повтор в пути, тот же адрес открыт заново, исход %s, пока экран читается',
    async (_, result, said, unsaid) => {
      const { client, end } = await doubtful();
      end.answer('completeTask', result).hold('completeTask');
      const again = complete(client);
      await end.flush();
      end.hold('listTasks');
      // Тот же адрес: сомнение осталось в области, а исход повтора — позже.
      const back = client.route('/');
      await end.flush();
      end.release('completeTask');
      await again;
      await end.flush();
      expect(left(client)).toHaveLength(1);

      end.release('listTasks');
      await back;
      await end.flush();

      const text = note(client) ?? '';
      for (const part of said) expect(text.split(part)).toHaveLength(2);
      for (const part of unsaid) expect(text).not.toContain(part);
      expect(left(client)).toEqual([]);
    },
  );

  test('удачный повтор вывел с экрана — сомнения о нём нет', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('createTask', silence),
    );
    await client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    expect(note(client)).toContain(ASK);
    end.answer('createTask', ok({ taskId: TASK_A }));

    await client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();

    expect(note(client) ?? '').not.toContain(FORM_TEXTS.unsure);
    expect(note(client) ?? '').not.toContain(PAGE_NOTES.unconfirmed);
    expect(client.region('main').check).toBeFalsy();
    expect(left(client)).toEqual([]);
  });

  test('экран встал отказом приложения — сомнение закрыто', async () => {
    const running = CoreErrors.REQUEST_CONFLICT.make({
      requestId: 'draft-1',
      reason: 'in_progress',
    });
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', err(ErrorDef.serialize(running))),
    );
    await complete(client);
    await end.flush();
    await leave(client);
    expect(only(client).text).toContain(FORM_TEXTS.stillRunning);
    end.answer('listTasks', denied);

    await client.route('/');
    await end.flush();

    expect(note(client) ?? '').not.toContain(FORM_TEXTS.unsure);
    expect(note(client) ?? '').not.toContain(PAGE_NOTES.unconfirmed);
    expect(note(client) ?? '').not.toContain(FORM_TEXTS.stillRunning);
    expect(left(client)).toEqual([]);
  });

  test('более раннее нажатие переносится', async () => {
    const { client, end } = await doubtful();
    end.answer('completeTask', denied);
    await complete(client);
    await end.flush();

    await leave(client);

    expect(only(client).text).toContain(PAGE_NOTES.earlierPress);
  });

  test('«Скрыть» убирает строку и после смены её слов', async () => {
    const running = CoreErrors.REQUEST_CONFLICT.make({
      requestId: 'draft-1',
      reason: 'in_progress',
    });
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', err(ErrorDef.serialize(running))),
    );
    await complete(client);
    await end.flush();
    await leave(client);
    expect(only(client).text).toContain(FORM_TEXTS.stillRunning);
    const act = only(client);
    end.drop();
    await client.attach(new StubEnd());
    expect(only(client).text).not.toBe(act.text);

    client.forgetLeft(act);

    expect(left(client)).toEqual([]);
  });

  test('другой человек — строк нет', async () => {
    const { client } = await doubtful();
    await leave(client);

    await client.attach(new StubEnd(OTHER));

    expect(left(client)).toEqual([]);
  });

  test('карточка из строки списка названа строкой', async () => {
    const { client } = await doubtfulCard();
    // В самой карточке — одна подпись действия: название стоит над ней.
    expect(note(client, 'modal')).not.toContain('Молоко');

    client.close('modal');

    expect(only(client).action).toBe(DONE_MILK);
  });

  test('карточка по ссылке — одна подпись действия', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
      CARD,
    );
    await client.openLink({ screen: CARD_ID, params: { taskId: TASK_B } });
    await client.submit('modal', 'complete', {});
    await end.flush();

    client.close('modal');

    expect(only(client).action).toBe('Выполнить');
  });

  test('две карточки — две строки', async () => {
    const { client, end } = await doubtfulCard(TASK_A);
    client.close('modal');
    await client.submit('main', 'open', { taskId: TASK_B });
    await client.submit('modal', 'complete', {});
    await end.flush();

    client.close('modal');

    expect(left(client).map((act) => act.action)).toEqual([
      'Выполнить — Хлеб',
      DONE_MILK,
    ]);
  });

  test('другой человек — имён строк нет', async () => {
    const { client } = await doubtfulCard();
    client.close('modal');
    await client.attach(new StubEnd(OTHER));
    // Вернулся прежний: имена прежнего захода стёрты.
    const next = new StubEnd().answer('completeTask', silence);
    await client.attach(next);
    await next.flush();
    await client.openLink({ screen: CARD_ID, params: { taskId: TASK_B } });
    await next.flush();
    await client.submit('modal', 'complete', {});
    await next.flush();
    expect(note(client, 'modal')).toContain(ASK);

    client.close('modal');

    expect(only(client).action).toBe('Выполнить');
  });
});

describe('PageClient — экран, чтение которого прервал обрыв, слов не берёт', () => {
  const UNDONE = 'Не выполнено';
  const spoken = (client: PageClient) =>
    left(client).map((act) => `${act.action}: ${act.text}`);
  const turns = async (end: StubEnd) => {
    for (let turn = 0; turn < 5; turn += 1) await end.flush();
  };

  /** Два нажатия в молчащую связь, «Профиль», сразу «Задачи», обрыв замечен. */
  const lost = async () => {
    const { client, end } = await tab(
      new StubEnd().hold('completeTask').hold('createTask'),
    );
    const done = complete(client);
    const made = client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    end.hold('listTasks').hold('listAssignedTasks');
    void leave(client);
    await end.flush();
    void client.route('/');
    await end.flush();
    end.drop();
    await done;
    await made;
    await turns(end);
    return { client, end };
  };
  const rows = [
    `${DONE_LABEL}: ${PAGE_NOTES.interruptedAct}`,
    `Создать задачу: ${UNDONE}`,
  ];
  const back = async (client: PageClient) => {
    const next = new StubEnd();
    await client.attach(next);
    await turns(next);
    return next;
  };

  test('обе строки без связи, те же после ухода; прочитан — слова в области', async () => {
    const { client, end } = await lost();
    expect(spoken(client)).toEqual(rows);
    expect(note(client) ?? '').not.toContain(DONE_LABEL);

    void client.route('/assigned');
    await end.flush();
    expect(spoken(client)).toEqual(rows);

    const next = await back(client);
    expect(spoken(client)).toEqual([
      `${DONE_LABEL}: ${PAGE_NOTES.unconfirmed}`,
      `Создать задачу: ${UNDONE}`,
    ]);
    await client.route('/');
    await next.flush();

    expect(note(client)).toContain(DONE_LABEL);
    expect(note(client)).toContain(UNDONE);
    expect(client.region('main').check).toBe(true);
    expect(left(client)).toEqual([]);
  });

  test('связь вернулась, пока стоит непрочитанный экран, — слова к нему', async () => {
    const { client } = await lost();

    await back(client);

    expect(client.region('main').view?.status).toBe('ready');
    expect(note(client)).toContain(PAGE_NOTES.unconfirmed);
    expect(note(client)).toContain(UNDONE);
    expect(client.region('main').check).toBe(true);
    expect(left(client)).toEqual([]);
  });

  test('восстановление экрана не удалось — сомнение в строке сразу', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const load = codes.screen.bind(codes);
    let broken = false;
    codes.screen = (def) =>
      broken && def === TaskListScreenDef
        ? Promise.reject(new Error('код не приехал'))
        : load(def);
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
      { codes },
    );
    await complete(client);
    await end.flush();
    end.drop();
    broken = true;

    await back(client);

    expect(client.region('main')).toMatchObject({
      status: 'empty',
      failed: true,
    });
    expect(note(client) ?? '').not.toContain(DONE_LABEL);
    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);

    broken = false;
    await client.retry('main');
    await turns(end);
    expect(note(client)).toContain(DONE_LABEL);
    expect(left(client)).toEqual([]);
  });

  /** Слова о «Выполнить» на экране, чтение которого не ответило. */
  const unanswered = async (result: SerializedResult) => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', result).hold('completeTask'),
    );
    const done = complete(client);
    await end.flush();
    await leave(client);
    end.release('completeTask');
    await done;
    await end.flush();
    end.answer('listTasks', silence);
    await client.route('/');
    await turns(end);
    expect(client.region('main')).toMatchObject({
      status: 'refused',
      failed: true,
    });
    expect(note(client)).toContain(DONE_LABEL);
    expect(left(client)).toEqual([]);
    end.answer('listTasks', ok(TASKS));
    return { client, end };
  };

  test.each([
    ['сомнение', silence],
    ['«Не выполнено»', denied],
  ] as const)(
    '«Повторить», потом обрыв: %s — строкой, прочитан — в области',
    async (_, result) => {
      const { client, end } = await unanswered(result);
      end.hold('listTasks');
      void client.retry('main');
      await end.flush();
      end.drop();
      await turns(end);

      expect(only(client).action).toBe(DONE_LABEL);
      expect(note(client) ?? '').not.toContain(DONE_LABEL);

      await back(client);
      expect(note(client)).toContain(DONE_LABEL);
      expect(left(client)).toEqual([]);
    },
  );

  test('чтение прервано раньше, чем пришли исходы, — те же строки', async () => {
    const { client, end } = await tab(
      new StubEnd().hold('completeTask').hold('createTask'),
    );
    const done = complete(client);
    const made = client.submit('main', 'create', { title: 'Яйца' });
    await end.flush();
    await leave(client);
    // Чтение уже ответило дефектом сервера: обрыв делает такой экран
    // непрочитанным, а исходы действий приходят следом.
    end.answer(
      'listTasks',
      err(ErrorDef.serialize(CoreErrors.SERVER_INTERNAL.make())),
    );
    await client.route('/');
    await turns(end);
    end.drop();
    await done;
    await made;
    await turns(end);

    expect(spoken(client)).toEqual(rows);
    expect(note(client) ?? '').not.toContain(DONE_LABEL);
  });

  test('исход того же дела на прерванном экране — прежнее сомнение о более раннем', async () => {
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
    );
    await complete(client);
    await end.flush();
    end.hold('createTask').hold('completeTask');
    const made = client.submit('main', 'create', { title: 'Яйца' });
    // Ждёт в очереди за «Создать» и на сервер не уйдёт.
    const again = complete(client);
    await end.flush();
    end.hold('listTasks');
    void leave(client);
    await end.flush();
    void client.route('/');
    await turns(end);
    end.drop();
    await made;
    await again;
    await turns(end);

    const [first] = left(client);
    expect(first?.action).toBe(DONE_LABEL);
    expect(first?.text).toContain(LEFT_NOTES.undone);
    expect(first?.text).toContain(PAGE_NOTES.earlierPress);
    expect(first?.text).not.toContain(PAGE_NOTES.unconfirmed);
  });

  test.each([
    ['сомнение', silence, PAGE_NOTES.unconfirmed],
    ['«Не выполнено»', denied, LEFT_NOTES.undone],
  ] as const)(
    'гость на экране входа: %s — строкой, после входа — в области',
    async (_, result, words) => {
      const { client, end } = await tab(
        new StubEnd().answer('completeTask', result).hold('completeTask'),
      );
      const done = complete(client);
      await end.flush();
      await leave(client);
      end.release('completeTask');
      await done;
      await turns(end);
      end.drop();
      const unauthorized = err(
        ErrorDef.serialize(
          CoreErrors.UNAUTHORIZED.make({ callerKind: 'guest' }),
        ),
      );
      const guest = new StubEnd(GUEST)
        .answer('listTasks', unauthorized)
        .answer('listAssignedTasks', unauthorized);
      await client.attach(guest);
      await turns(guest);

      await client.route('/');
      await turns(guest);

      expect(only(client).text).toContain(words);
      expect(note(client) ?? '').not.toContain(DONE_LABEL);
      guest.drop();
      await back(client);
      expect(note(client)).toContain(words);
      expect(left(client)).toEqual([]);
    },
  );

  test('проверенное, а экран не восстановился — снова неизвестно и строкой', async () => {
    const codes = exampleCodes({}, ExamplePagesUiAppDef);
    const load = codes.screen.bind(codes);
    let broken = false;
    codes.screen = (def) =>
      broken && def === TaskListScreenDef
        ? Promise.reject(new Error('код не приехал'))
        : load(def);
    const { client, end } = await tab(
      new StubEnd().answer('completeTask', silence),
      { codes },
    );
    await complete(client);
    await end.flush();
    await client.check('main');
    await turns(end);
    expect(note(client)).toContain(PAGE_NOTES.checked);
    end.drop();
    broken = true;

    await back(client);

    expect(client.region('main').status).toBe('empty');
    expect(client.region('main').check).toBeUndefined();
    expect(note(client) ?? '').not.toContain(DONE_LABEL);
    expect(only(client).text).toBe(PAGE_NOTES.unconfirmed);
  });

  test('«Повторить» без связи — сомнение строкой', async () => {
    const { client, end } = await unanswered(silence);
    end.drop();

    void client.retry('main');
    await turns(end);

    expect(only(client).action).toBe(DONE_LABEL);
    await back(client);
    expect(note(client)).toContain(DONE_LABEL);
    expect(left(client)).toEqual([]);
  });
});

const DONE_MILK = 'Выполнить — Молоко';

describe('PageLeftActs — строка на имя', () => {
  test('два дела с одним именем — одна строка, «Скрыть» убирает оба', () => {
    const acts = new PageLeftActs(() => undefined);
    const place = {
      region: 'main' as const,
      address: LIST,
      screen: 'Мои задачи',
      nameOf: () => 'Выполнить',
    };
    const said = (deed: string) => PageWords.of({ ...lasting(deed), deed }, 1);

    acts.carry(place, said('первое').join(said('второе')), 2);

    expect(acts.source.get().map((act) => act.text)).toEqual(['первое второе']);
    const [row] = acts.source.get();
    if (row === undefined) throw new Error('ждали строку');
    acts.forget(row);
    expect(acts.source.get()).toEqual([]);
  });
});
