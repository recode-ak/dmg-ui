import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok, type SerializedResult } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { TaskEvents } from 'dmg-core/testing/example';
import type { ActionOutcome, InputForm } from 'dmg-ui';
import {
  ASSIGNED_ID,
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  LIST_ID,
  TASK_A,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { ManualPageClock } from '../../testing';
import { PageClient } from '../client/page-client';
import type { PageForm, PageRowButton } from '../view/page-form.types';
import { PageFormSent } from '../view/page-form-sent';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import type { PageViewState } from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ClientMessage, ServerMessage } from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import type { ModuleGiven, ModuleRegion } from './module.types';
import { ModulePages } from './module-pages';

const SUBJECT_ID = testUuid(1);
const AT = Date.UTC(2026, 0, 1);
const TASKS = [
  {
    uuid: TASK_A,
    createdAt: AT,
    updatedAt: AT,
    version: 1,
    ownerId: SUBJECT_ID,
    title: 'Хлеб',
    status: 'open',
  },
];

/** Данное модулю, показанному в области страницы. */
const inRegion = (region: 'main' | 'side'): ModuleGiven => ({
  app: {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    theme: 'light',
    link: 'online',
    readOnly: false,
  },
  at: { kind: 'page', region, href: '/' },
  kept: {},
});

/** Конец провода клиента: на вызов UC отвечает готовым ответом микрозадачей. */
class StubEnd implements ClientEnd {
  readonly context = {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    delegate: false,
    readOnly: false,
    subject: { uuid: SUBJECT_ID, roles: [] },
  };
  readonly calls: string[] = [];
  private readonly handlers: ((message: ServerMessage) => void)[] = [];
  /** Ключ повтора отправок создания. */
  readonly keys: unknown[] = [];
  readonly answers: Record<string, SerializedResult> = {
    listTasks: ok(TASKS),
    listAssignedTasks: ok([]),
    createTask: ok({ taskId: TASK_A }),
    getUser: ok({ userId: SUBJECT_ID, active: true }),
    completeTask: ok({ taskId: TASK_A }),
    completeTasks: ok({ completed: 1 }),
  };

  /** Подписки клиента. */
  readonly watches: string[] = [];

  onMessage(handler: (message: ServerMessage) => void): void {
    this.handlers.push(handler);
  }

  emit(message: ServerMessage): void {
    for (const handler of this.handlers) handler(message);
  }

  onBreak(): void {}

  close(): void {}

  send(message: ClientMessage): void {
    if (message.kind === 'watch') this.watches.push(message.watch);
    if (message.kind !== 'call') return;
    this.calls.push(message.call.uc);
    if (message.call.uc === 'createTask' && 'requestId' in message.call) {
      this.keys.push(message.call.requestId);
    }
    const result = this.answers[message.call.uc];
    if (result === undefined) {
      throw new Error(`StubEnd: нет ответа на ${message.call.uc}`);
    }
    Promise.resolve().then(() => {
      for (const handler of this.handlers) {
        handler({ kind: 'result', id: message.id, result });
      }
    });
  }
}

const setup = async (module = 'todo') => {
  const end = new StubEnd();
  let requests = 0;
  const clock = new ManualPageClock();
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end,
    observer: new MemoryUiObserver(),
    clock,
    reviveSubject: () => ({ uuid: SUBJECT_ID, hasRole: () => false }),
    requestIds: () => `r-${++requests}`,
  });
  const def = ExampleUiSetDef.modules.find((m) => m.name === module);
  if (def === undefined) throw new Error(`нет модуля ${module}`);
  const faults: unknown[] = [];
  const pages = new ModulePages(client, def, {
    set: ExampleUiSetDef,
    faults: (error) => faults.push(error),
  });
  const page = pages.of(inRegion('main'));
  const log: ModuleRegion[] = [];
  page.source.subscribe((value) => log.push(value));
  await client.route('/');
  /** Сигнал перечитывания по первой подписке. */
  const signal = () =>
    end.emit({
      kind: 'signal',
      watch: end.watches[0] ?? '',
      signal: {
        event: TaskEvents.created.name,
        eventId: 'e-1',
        trace: {
          cause: { kind: 'event', eventId: 'e-1' },
          correlationId: 'e-1',
        },
      },
    });
  return { client, end, pages, page, log, faults, clock, signal };
};

const flush = async () => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};

const formOf = (region: ModuleRegion, name: string): PageForm => {
  const form = region.forms.forms.find((f) => f.name === name);
  if (form === undefined) throw new Error(`нет формы ${name}`);
  return form;
};

const titleOf = (region: ModuleRegion) =>
  formOf(region, 'create').form?.field('title');

const buttonOf = (region: ModuleRegion, action: string): PageRowButton => {
  const button = region.forms.rows[0]?.rows[0]?.find(
    (item) => item.action === action,
  );
  if (button === undefined) throw new Error(`нет кнопки ${action}`);
  return button;
};

/**
 * Страница поверх подставки клиента: область — ячейка с настоящим видом
 * списка; `calls` — ревизия и вход вызова, как их получил клиент.
 */
const stubbed = async () => {
  const { client } = await setup();
  const ready = client.region('main');
  const { view } = ready;
  if (view === undefined) throw new Error('нет вида');
  const state = new ViewCell<PageViewState>(ready);
  const calls: unknown[][] = [];
  const answer = async (...args: unknown[]): Promise<ActionOutcome> => {
    calls.push(args.slice(1));
    return { kind: 'stayed', revision: 9 };
  };
  const stub = { source: () => state, submit: answer, submitInput: answer };
  const faults: unknown[] = [];
  const page = new ModulePages(stub as unknown as PageClient, TodoUiModuleDef, {
    set: ExampleUiSetDef,
    faults: (error) => faults.push(error),
  }).of(inRegion('main'));
  /** Тот же экран: другая ревизия или другая карточка (адрес). */
  const show = (revision: number, params = view.address.params) => {
    const address = { ...view.address, params };
    state.set({ ...ready, address, view: { ...view, address, revision } });
  };
  return { page, calls, show, view, state, ready, faults };
};

describe('ModulePage — чтение по сигналу не ответило', () => {
  test('повтор удался — набранное в той же форме на месте', async () => {
    const { client, end, page, clock, signal } = await setup();
    formOf(page.source.get(), 'create').form?.enter('title', 'Набранное');
    end.answers.listTasks = err(
      ErrorDef.serialize(
        CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
      ),
    );
    signal();
    await flush();
    expect(client.region('main').stale).toBe('behind');
    const stale = formOf(page.source.get(), 'create').form;

    end.answers.listTasks = ok(TASKS);
    clock.advance(clock.pending()[0] ?? 0);
    await flush();

    expect(client.region('main').stale).toBeUndefined();
    expect(formOf(page.source.get(), 'create').form).toBe(stale as never);
    expect(titleOf(page.source.get())?.value).toBe('Набранное');
  });
});

describe('ModulePage — из какого вида форма и кнопка', () => {
  test('другая карточка: stale с нынешней ревизией, вызова нет', async () => {
    const { page, calls, show } = await stubbed();
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', 'Хлеб');
    const button = buttonOf(page.source.get(), 'complete');

    show(5, { page: 7 });

    const stale = { kind: 'stale' as const, revision: 5 };
    expect(await page.send(form)).toEqual(stale);
    expect(await page.press(button)).toEqual(stale);
    expect(calls).toEqual([]);
  });

  test('тот же адрес после обновления: send — с нынешней ревизией, press — с ревизией своего вида', async () => {
    const { page, calls, show, view } = await stubbed();
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', 'Хлеб');
    const button = buttonOf(page.source.get(), 'complete');

    show(view.revision + 3);
    await page.send(form);
    await page.press(button);

    expect(calls[0]?.slice(0, 3)).toEqual([
      'create',
      { title: 'Хлеб' },
      view.revision + 3,
    ]);
    expect(calls[1]).toEqual(['complete', button.input, view.revision]);
  });

  test('копия формы и кнопки — не молча: запись в faults, вызова нет', async () => {
    const { page, end, faults } = await setup();
    const form = formOf(page.source.get(), 'create');
    const button = buttonOf(page.source.get(), 'complete');
    const sent = end.calls.length;

    expect(await page.send({ ...form })).toBeUndefined();
    expect(faults).toHaveLength(1);
    expect(await page.press({ ...button })).toBeUndefined();
    expect(faults).toHaveLength(2);
    expect(String(faults[0])).toContain('как есть');
    expect(end.calls).toHaveLength(sent);
  });

  test('форма и кнопка прежнего адреса — stale, в faults пусто', async () => {
    const { page, calls, show, faults } = await stubbed();
    const form = formOf(page.source.get(), 'create');
    const button = buttonOf(page.source.get(), 'complete');

    show(5, { page: 7 });

    expect((await page.send(form))?.kind).toBe('stale');
    expect((await page.press(button))?.kind).toBe('stale');
    expect(faults).toEqual([]);
    expect(calls).toEqual([]);
  });

  test('send несёт requestId и expectedVersion формы', async () => {
    const { page, calls, view, state, ready } = await stubbed();
    state.set({
      ...ready,
      view: {
        ...view,
        actions: view.actions.map((action) =>
          action.name === 'create'
            ? { ...action, editing: { version: 4 } }
            : action,
        ),
      },
    });
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', 'Хлеб');
    const requestId = form.form?.toJSON().requestId;

    await page.send(form);

    expect(calls[0]?.[3]).toEqual({
      requestId: requestId as string,
      expectedVersion: 4,
    });
  });
});

describe('ModulePages', () => {
  test('черновики из условий доходят до модели формы', async () => {
    const { client } = await setup();
    const store = new PageMemoryDrafts();
    const page = new ModulePages(client, TodoUiModuleDef, {
      set: ExampleUiSetDef,
      faults: () => {},
      drafts: { store, owner: () => 'anna' },
    }).of(inRegion('main'));
    const form = formOf(page.source.get(), 'create');

    form.form?.enter('title', 'Хлеб');

    const address = JSON.stringify(client.region('main').view?.address);
    expect(store.read(`dmg:draft:anna|${address}|action|create`)).toContain(
      'Хлеб',
    );
  });

  test('на область — одна ModulePage', async () => {
    const { pages, page } = await setup();

    expect(pages.of(inRegion('main'))).toBe(page);
    expect(pages.of(inRegion('side'))).not.toBe(page);
  });

  test('место на чужом экране — ошибка программиста', async () => {
    const { pages } = await setup();
    const given: ModuleGiven = {
      ...inRegion('main'),
      at: { kind: 'place', place: 'profile.tasks', data: {} },
    };

    expect(() => pages.of(given)).toThrow(/област/);
  });
});

describe('ModulePage', () => {
  test('своя область: состояние и формы; один объект состояния — один набор форм', async () => {
    const { client, page, log } = await setup();
    const value = page.source.get();

    expect(value.state).toBe(client.region('main'));
    expect(value.state.address?.screen).toBe(LIST_ID);
    expect(formOf(value, 'create').form).toBeDefined();
    expect(page.source.get()).toBe(value);
    expect(log.at(-1)).toBe(value);
    expect(log.map((entry) => entry.state.status)).toEqual([
      'empty',
      'loading',
      'ready',
    ]);
  });

  test('экран другого модуля в источник не попадает, действия из него не идут', async () => {
    const { client, page, end, log } = await setup();
    const todo = page.source.get();
    const create = formOf(todo, 'create');

    await client.route('/profile/profileSummary');
    const calls = end.calls.length;

    expect(client.region('main').status).toBe('ready');
    expect(page.source.get().state).toStrictEqual({
      status: 'empty',
      refreshing: false,
      issues: [],
    });
    expect(page.source.get().forms.forms).toEqual([]);
    expect(
      log.every(
        (entry) =>
          entry.state.address === undefined ||
          entry.state.address.screen === LIST_ID,
      ),
    ).toBe(true);
    expect(await page.send(create)).toBeUndefined();
    expect(await page.confirm()).toBeUndefined();
    expect(
      await page.press({
        action: 'complete',
        label: '',
        input: { taskId: TASK_A },
        available: true,
      }),
    ).toBeUndefined();
    expect(end.calls).toHaveLength(calls);
  });

  test('неготовая форма — incomplete и одно оповещение с замечаниями; заполненная уходит клиенту', async () => {
    const { page, end, log } = await setup();
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', '');
    const before = log.length;

    expect(await page.send(form)).toEqual({ kind: 'incomplete' });

    expect(log).toHaveLength(before + 1);
    expect(
      log
        .at(-1)
        ?.forms.forms.find((f) => f.name === 'create')
        ?.form?.bind('title').issues.length,
    ).toBeGreaterThan(0);
    expect(end.calls).toEqual(['listTasks']);

    form.form?.enter('title', 'Молоко');
    const outcome = await page.send(form);

    expect(outcome?.kind).toBe('exited');
    expect(end.calls).toContain('createTask');
    expect(formOf(page.source.get(), 'create').form).not.toBe(form.form);
    expect(titleOf(page.source.get())?.value).toBe('Новая задача');
  });

  test('после отправки форма чистая, и источник оповещён без события клиента', async () => {
    const { client, page, log } = await setup();
    const form = formOf(page.source.get(), 'toggle');
    form.form?.enter('taskId', TASK_A);

    expect((await page.send(form))?.kind).toBe('changed');

    const after = page.source.get();
    expect(after.state).toBe(client.region('main'));
    expect(formOf(after, 'toggle').form).not.toBe(form.form);
    expect(formOf(after, 'toggle').form?.field('taskId').value).toBeUndefined();
    expect(log.at(-1)).toBe(after);
  });

  test('send локальной формы зовёт local; press, действие без полей и confirm идут клиенту', async () => {
    const { client, pages, page, end } = await setup();
    const local = formOf(page.source.get(), 'toggle');
    local.form?.enter('taskId', TASK_A);

    expect((await page.send(local))?.kind).toBe('changed');
    expect(end.calls).toEqual(['listTasks']);

    const many = formOf(page.source.get(), 'completeSelected');
    expect((await page.send(many))?.kind).toBe('confirm');
    expect((await page.confirm())?.kind).toBe('stayed');
    expect(end.calls).toContain('completeTasks');

    const row = page.source
      .get()
      .forms.rows[0]?.rows[0]?.find((button) => button.action === 'complete');
    if (row === undefined) throw new Error('нет кнопки строки');
    expect((await page.press(row))?.kind).toBe('stayed');
    expect(end.calls).toContain('completeTask');

    await page.open({ screen: ASSIGNED_ID, params: {} });
    // Куда открыть, решает размещение приложения: назначенные — в соседней.
    expect(client.region('side').address?.screen).toBe(ASSIGNED_ID);
    pages.of(inRegion('side')).close();
    expect(client.region('side').status).toBe('empty');
  });

  test('close закрывает только свою область: чужой экран остаётся', async () => {
    const { client, page } = await setup();
    await page.open({ screen: ASSIGNED_ID, params: {} });
    const def = ExampleUiSetDef.modules.find((m) => m.name === 'profile');
    if (def === undefined) throw new Error('нет модуля profile');
    const alien = new ModulePages(client, def, {
      set: ExampleUiSetDef,
      faults: () => {},
    });

    alien.of(inRegion('side')).close();

    expect(client.region('side').address?.screen).toBe(ASSIGNED_ID);
  });

  test('close свой экран без вида — во время загрузки — тоже закрывает', async () => {
    const { client, pages, page } = await setup();
    const opened = page.open({ screen: ASSIGNED_ID, params: {} });
    expect(client.region('side').status).toBe('loading');

    pages.of(inRegion('side')).close();

    expect(client.region('side').status).toBe('empty');
    await opened;
  });

  test('бросок слушателя источника уходит в faults', async () => {
    const { page, faults } = await setup();
    const broken = new Error('рисовальщик упал');

    page.source.subscribe(() => {
      throw broken;
    });

    expect(faults).toEqual([broken]);
  });
});

/**
 * Страница модуля поверх подставки клиента: область показывает подтверждение
 * действия `create`, отправка формы просит его, «Да» отвечает `confirmed`.
 */
const confirming = async (confirmed: ActionOutcome) => {
  const { client } = await setup();
  const state: PageViewState = {
    ...client.region('main'),
    confirm: { action: 'create', label: 'Создать?', description: 'Задачу' },
  };
  const metas: (string | undefined)[] = [];
  const stub = {
    source: () => new ViewCell(state),
    submit: async (
      _region: unknown,
      _name: unknown,
      _input: unknown,
      _revision: unknown,
      meta?: { readonly requestId: string },
    ) => {
      metas.push(meta?.requestId);
      // Как клиент: вопрос помнит ключ запроса отправки.
      if (state.confirm && meta) {
        PageFormSent.ask(state.confirm, meta.requestId);
      }
      return { kind: 'confirm' };
    },
    confirm: async () => confirmed,
  };
  const page = new ModulePages(stub as unknown as PageClient, TodoUiModuleDef, {
    set: ExampleUiSetDef,
    faults: () => {},
  }).of(inRegion('main'));
  const form = formOf(page.source.get(), 'create');
  form.form?.enter('title', 'Молоко');
  await page.send(form);
  return { page, form, metas };
};

describe('ModulePage — отказ клиента', () => {
  const broken = new Error('клиент отказал');
  const reject = async () => {
    throw broken;
  };
  const failing = async () => {
    const { client } = await setup();
    const state: PageViewState = {
      ...client.region('main'),
      confirm: { action: 'create', label: 'Создать?', description: 'Задачу' },
    };
    const faults: unknown[] = [];
    const stub = {
      source: () => new ViewCell(state),
      submit: reject,
      submitInput: reject,
      confirm: reject,
    };
    const page = new ModulePages(
      stub as unknown as PageClient,
      TodoUiModuleDef,
      { set: ExampleUiSetDef, faults: (error) => faults.push(error) },
    ).of(inRegion('main'));
    return { page, faults };
  };

  test('send, press и confirm: отказ — в faults, наружу undefined', async () => {
    const { page, faults } = await failing();
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', 'Молоко');
    const button = buttonOf(page.source.get(), 'complete');

    expect(await page.send(form)).toBeUndefined();
    expect(await page.press(button)).toBeUndefined();
    expect(await page.confirm()).toBeUndefined();

    expect(faults).toEqual([broken, broken, broken]);
    // Отказ не забывает набранное.
    expect(formOf(page.source.get(), 'create').form).toBe(form.form);
  });
});

describe('ModulePage.confirm', () => {
  test('успех: форма действия чистая, ключ повтора новый', async () => {
    const { page, form, metas } = await confirming({
      kind: 'stayed',
      revision: 2,
    });

    await page.confirm();

    const after = formOf(page.source.get(), 'create');
    expect(after.form).not.toBe(form.form);
    expect(titleOf(page.source.get())?.value).toBe('Новая задача');
    await page.send(after);
    expect(metas).toHaveLength(2);
    expect(metas[1]).not.toBe(metas[0]);
  });

  test('отказ с полем: замечание у поля той же формы', async () => {
    const { page, form } = await confirming({
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Занято' }],
    });

    await page.confirm();

    expect(formOf(page.source.get(), 'create').form).toBe(form.form);
    expect(titleOf(page.source.get())?.issues).toEqual(['Занято']);
  });
});

describe('ModulePage — «Да» чужому подтверждению', () => {
  test('вопрос кнопки строки: набранное в форме того же действия цело', async () => {
    const { client } = await setup();
    // Вопрос задан не этой формой: её ключ запроса с ним не уходил.
    const state: PageViewState = {
      ...client.region('main'),
      confirm: { action: 'create', label: 'Создать?', description: 'Задачу' },
    };
    const stub = {
      source: () => new ViewCell(state),
      confirm: async () => ({ kind: 'stayed', revision: 2 }),
    };
    const page = new ModulePages(
      stub as unknown as PageClient,
      TodoUiModuleDef,
      { set: ExampleUiSetDef, faults: () => {} },
    ).of(inRegion('main'));
    const form = formOf(page.source.get(), 'create');
    form.form?.enter('title', 'Молоко');

    expect((await page.confirm())?.kind).toBe('stayed');

    expect(formOf(page.source.get(), 'create').form).toBe(form.form);
    expect(titleOf(page.source.get())?.value).toBe('Молоко');
  });
});

describe('ModulePage — дописанное, пока ответ в пути', () => {
  const requestIdOf = (page: PageForm) => page.form?.toJSON().requestId;

  test('форма создания: текст, форма и key прежние, requestId новый, следующая отправка исполняется', async () => {
    const { page, end, log } = await setup();
    const sent = formOf(page.source.get(), 'create');
    sent.form?.enter('title', 'Молоко');
    const requestId = requestIdOf(sent);

    const pending = page.send(sent);
    sent.form?.enter('title', 'Молоко и хлеб');
    expect((await pending)?.kind).toBe('exited');

    const after = formOf(page.source.get(), 'create');
    expect(after.form).toBe(sent.form as InputForm);
    expect(after.key).toBe(sent.key);
    expect(titleOf(page.source.get())?.value).toBe('Молоко и хлеб');
    expect(requestIdOf(after)).not.toBe(requestId);
    expect(log.at(-1)).toBe(page.source.get());

    expect((await page.send(after))?.kind).toBe('exited');
    expect(end.calls.filter((uc) => uc === 'createTask')).toHaveLength(2);
    expect(formOf(page.source.get(), 'create').key).not.toBe(sent.key);
    expect(titleOf(page.source.get())?.value).toBe('Новая задача');
  });

  test('двойной send одной формы: один вызов, дописанное остаётся', async () => {
    const { page, end } = await setup();
    const sent = formOf(page.source.get(), 'create');
    sent.form?.enter('title', 'Молоко');

    const both = [page.send(sent), page.send(sent)];
    sent.form?.enter('title', 'Хлеб');
    await Promise.all(both);

    expect(end.calls.filter((uc) => uc === 'createTask')).toHaveLength(1);
    expect(formOf(page.source.get(), 'create').key).toBe(sent.key);
    expect(titleOf(page.source.get())?.value).toBe('Хлеб');
  });

  test('вопрос, правка, «Да» — правка остаётся', async () => {
    const { page, form } = await confirming({ kind: 'stayed', revision: 2 });
    form.form?.enter('title', 'Хлеб');

    await page.confirm();

    const after = formOf(page.source.get(), 'create');
    expect(after.key).toBe(form.key);
    expect(titleOf(page.source.get())?.value).toBe('Хлеб');
  });
});

describe('ModulePage — отправил форму и ушёл', () => {
  const sentAndLeft = async (result?: SerializedResult) => {
    const { client, end } = await setup();
    if (result !== undefined) end.answers.createTask = result;
    const page = new ModulePages(client, TodoUiModuleDef, {
      set: ExampleUiSetDef,
      faults: () => {},
      drafts: { store: new PageMemoryDrafts(), owner: () => 'anna' },
    }).of(inRegion('main'));
    const sent = formOf(page.source.get(), 'create');
    sent.form?.enter('title', 'Молоко');
    const { requestId } = sent.form?.toJSON() ?? {};

    const pending = page.send(sent);
    await client.route('/assigned');
    await pending;
    await client.route('/');
    return { end, requestId, after: formOf(page.source.get(), 'create') };
  };

  test('отказ: набранное цело, ключ повтора прежний', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManageAll',
      denyMessage: 'Нельзя',
    });

    const { after, requestId } = await sentAndLeft(
      err(ErrorDef.serialize(denied)),
    );

    expect(after.form?.field('title')?.value).toBe('Молоко');
    expect(after.form?.toJSON().requestId).toBe(requestId as string);
  });

  test('успех: черновика нет', async () => {
    const { after, end, requestId } = await sentAndLeft();

    expect(end.calls).toContain('createTask');
    expect(after.form?.field('title')?.value).toBe('Новая задача');
    expect(after.form?.toJSON().requestId).not.toBe(requestId as string);
  });
});

describe('ModulePage — шаговая форма', () => {
  test('incomplete: степпер уже на поле с замечанием', async () => {
    const { client } = await setup();
    const state = client.region('main');
    const { view } = state;
    if (view === undefined) throw new Error('нет вида');
    const long: PageViewState = {
      ...state,
      view: {
        ...view,
        actions: view.actions.map((action) =>
          action.name === 'create'
            ? {
                ...action,
                fields: [
                  ...(action.fields ?? []),
                  {
                    name: 'note',
                    label: 'Заметка',
                    kind: 'string',
                    optional: true,
                  },
                ],
              }
            : action,
        ),
      },
    };
    const page = new ModulePages(
      { source: () => new ViewCell(long) } as unknown as PageClient,
      TodoUiModuleDef,
      { set: ExampleUiSetDef, faults: () => {}, stepAfter: 1 },
    ).of(inRegion('main'));
    const seen: (string | undefined)[] = [];
    page.source.subscribe((value) =>
      seen.push(formOf(value, 'create').stepper?.current()),
    );
    const form = formOf(page.source.get(), 'create');
    form.stepper?.go('note');
    form.form?.enter('title', '');
    const before = seen.length;

    expect(await page.send(form)).toEqual({ kind: 'incomplete' });

    expect(seen.slice(before)).toEqual(['title']);
  });
});

describe('ModulePage.decline — «Отмена»', () => {
  test('своя область: вопрос снят', async () => {
    const { client, page } = await setup();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});

    expect(page.decline()).toBe(true);

    expect(client.region('main').confirm).toBeUndefined();
    expect(page.source.get().state.confirm).toBeUndefined();
  });

  test('на чужом экране вопрос не снимает', async () => {
    const { client } = await setup();
    await client.local('main', 'toggle', { taskId: TASK_A });
    await client.submit('main', 'completeSelected', {});
    const def = ExampleUiSetDef.modules.find((m) => m.name === 'profile');
    if (def === undefined) throw new Error('нет модуля profile');
    const alien = new ModulePages(client, def, {
      set: ExampleUiSetDef,
      faults: () => {},
    });

    expect(alien.of(inRegion('main')).decline()).toBe(true);
    expect(alien.of(inRegion('side')).decline()).toBe(true);

    expect(client.region('main').confirm?.action).toBe('completeSelected');
  });
});

describe('ModulePage.check — действие могло записаться (D-UI-248)', () => {
  const SILENCE = err(
    ErrorDef.serialize(
      CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
    ),
  );

  /** Название набрано и отправлено, сервис не ответил. */
  const doubtful = async () => {
    const t = await setup();
    t.end.answers.createTask = SILENCE;
    formOf(t.page.source.get(), 'create').form?.enter('title', 'Яйца');
    await t.page.send(formOf(t.page.source.get(), 'create'));
    return t;
  };

  test('экран свежий, набранное цело, вторая отправка — с тем же ключом', async () => {
    const { page, end } = await doubtful();
    expect(page.source.get().state.check).toBe(true);

    await page.check();

    expect(page.source.get().state).toMatchObject({
      check: true,
      note: expect.stringMatching(/^«Создать задачу»\. Экран обновлён\./),
    });
    expect(titleOf(page.source.get())?.value).toBe('Яйца');
    await page.send(formOf(page.source.get(), 'create'));
    expect(end.keys).toHaveLength(2);
    expect(end.keys[1]).toBe(end.keys[0]);
  });

  test('чтение не ответило — набранное цело', async () => {
    const { page, end } = await doubtful();
    end.answers.listTasks = SILENCE;

    await page.check();

    expect(page.source.get().state.status).toBe('ready');
    expect(page.source.get().state.check).toBe(true);
    expect(titleOf(page.source.get())?.value).toBe('Яйца');
  });

  test('в области чужой экран — не читает', async () => {
    const { page, end, client } = await setup('users');
    const calls = end.calls.length;

    await page.check();

    expect(client.region('main').status).toBe('ready');
    expect(end.calls).toHaveLength(calls);
  });

  test('экрана нет, а `check` есть — зовёт клиента: тот откроет заново', async () => {
    const state = new ViewCell<PageViewState>({
      status: 'empty',
      refreshing: false,
      issues: [],
      check: true,
    });
    const checked: string[] = [];
    const stub = {
      source: () => state,
      check: async (region: string) => {
        checked.push(region);
      },
    };
    const page = new ModulePages(
      stub as unknown as PageClient,
      TodoUiModuleDef,
      { set: ExampleUiSetDef, faults: () => {} },
    ).of(inRegion('main'));

    await page.check();

    expect(checked).toEqual(['main']);
  });
});
