import { describe, expect, it } from 'bun:test';
import type { ActionOutcome } from 'dmg-ui';
import type {
  ModulePage,
  ModuleRegion,
  ModuleSendOutcome,
  PageForm,
  PageRowButton,
} from 'dmg-ui/web-ui';
import { ScreenSession } from './screen-session';

const LIST = { screen: 'set/mod/list', params: { page: 0 } };
const form: PageForm = {
  kind: 'action',
  name: 'create',
  key: 'r-1',
  label: 'Создать задачу',
  description: '',
  primary: true,
  available: true,
};
const row = (id: string, available = true): PageRowButton => ({
  action: 'complete',
  label: 'Выполнить',
  input: { taskId: id },
  available,
});
const question = { action: 'completeSelected', label: 'Да?', description: '' };

const region = (
  status: ModuleRegion['state']['status'],
  over: Partial<ModuleRegion['state']> = {},
): ModuleRegion => ({
  state: {
    status,
    address: LIST,
    refreshing: false,
    issues: [],
    ...(status === 'ready' ? { view: { data: {} } as never } : {}),
    ...over,
  },
  forms: { forms: [form], links: [], rows: [] },
});

/** Страница модуля: значение, слушатели и нажатия, ждущие ответа. */
const stubPage = (first: ModuleRegion = region('ready')) => {
  let current = first;
  const listeners = new Set<(value: ModuleRegion) => void>();
  const calls: unknown[] = [];
  const answers: ((error?: Error, outcome?: unknown) => void)[] = [];
  const answer = <T>(value: T) =>
    new Promise<T>((resolve, reject) => {
      answers.push((error, outcome) =>
        error ? reject(error) : resolve((outcome ?? value) as T),
      );
    });
  /** Как клиент: отменённый вопрос не отдаётся, пока не спросят заново. */
  let declined = false;
  let confirming = false;
  const shown = (): ModuleRegion => {
    if (!declined) return current;
    const { confirm: _, ...state } = current.state;
    return { ...current, state };
  };
  const tell = () => {
    for (const listener of listeners) listener(shown());
  };
  const asking = <T extends { readonly kind: string }>(value: Promise<T>) =>
    value.then((outcome) => {
      if (outcome.kind === 'confirm') declined = false;
      return outcome;
    });
  const page: ModulePage = {
    source: {
      get: shown,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(shown());
        return () => listeners.delete(listener);
      },
    },
    send: (sent) => {
      calls.push(['send', sent.name]);
      return asking(answer<ModuleSendOutcome>({ kind: 'stale', revision: 1 }));
    },
    press: (button) => {
      calls.push(['press', button.input]);
      return answer<ActionOutcome>({ kind: 'stale', revision: 1 });
    },
    check: () => {
      calls.push(['check']);
      return answer<void>(undefined);
    },
    confirm: () => {
      calls.push(['confirm']);
      confirming = true;
      return answer<ActionOutcome>({ kind: 'stale', revision: 1 }).finally(
        () => {
          confirming = false;
        },
      );
    },
    decline: () => {
      if (confirming) return false;
      declined = true;
      tell();
      return true;
    },
    open: async () => {},
    close: () => {},
  };
  return {
    page,
    calls,
    change: (next: ModuleRegion) => {
      current = next;
      if (next.state.confirm === undefined) declined = false;
      tell();
    },
    /** Ответить на самое давнее нажатие; с ошибкой — отказом. */
    answer: (error?: Error, outcome?: unknown) =>
      answers.shift()?.(error, outcome),
  };
};

describe('ScreenSession — прежний экран, пока грузится новый', () => {
  it('ready → loading → ready: при загрузке виден прежний вид с past', () => {
    const stub = stubPage();
    const { source } = ScreenSession.of(stub.page);
    const old = source.get();
    expect(old.past).toBe(false);

    stub.change(region('loading'));

    expect(source.get().past).toBe(true);
    expect(source.get().state.status).toBe('ready');
    expect(source.get().state.view).toBe(old.state.view);
    expect(source.get().forms).toBe(old.forms);

    stub.change(region('ready'));
    expect(source.get().past).toBe(false);
  });

  it('после чужого экрана и отказа старого не остаётся', () => {
    for (const gone of ['empty', 'refused'] as const) {
      const stub = stubPage();
      const { source } = ScreenSession.of(stub.page);

      stub.change(region(gone));
      stub.change(region('loading'));

      expect(source.get()).toMatchObject({
        past: false,
        state: { status: 'loading' },
      });
    }
  });

  it('пока экран прежний, действия не уходят', async () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);
    stub.change(region('loading'));

    await session.send(form);
    await session.press(row('1'));

    expect(stub.calls).toEqual([]);
  });

  it('без связи и у недоступной кнопки действия не уходят', async () => {
    const offline = stubPage(region('ready', { stale: 'offline' }));
    await ScreenSession.of(offline.page).send(form);
    const live = stubPage();
    await ScreenSession.of(live.page).press(row('1', false));
    await ScreenSession.of(live.page).send({ ...form, available: false });

    expect(offline.calls).toEqual([]);
    expect(live.calls).toEqual([]);
  });

  it('один сеанс на страницу модуля', () => {
    const { page } = stubPage();

    expect(ScreenSession.of(page)).toBe(ScreenSession.of(page));
  });
});

describe('ScreenSession — нажатие, ждущее ответа', () => {
  it('повтор до ответа не уходит; после исхода ключ снят', async () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);
    const key = ScreenSession.key(LIST, 'create');

    const first = session.send(form);
    expect(await session.send(form)).toBeUndefined();

    expect(stub.calls).toEqual([['send', 'create']]);
    expect([...session.source.get().busy]).toEqual([key]);
    stub.answer();
    await first;
    expect([...session.source.get().busy]).toEqual([]);
  });

  it('после броска ключ снят тоже', async () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);

    const first = session.press(row('1'));
    stub.answer(new Error('отказ'));
    await expect(first).rejects.toThrow('отказ');

    expect([...session.source.get().busy]).toEqual([]);
  });

  it('та же строка с другим входом — свой вызов', () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);

    void session.press(row('1'));
    void session.press(row('2'));
    void session.press(row('1'));

    expect(stub.calls).toEqual([
      ['press', { taskId: '1' }],
      ['press', { taskId: '2' }],
    ]);
  });

  it('отметки разных строк не мешают друг другу', () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);

    void session.send(form, 'a');
    void session.send(form, 'b');
    void session.send(form, 'a');

    expect(stub.calls).toEqual([
      ['send', 'create'],
      ['send', 'create'],
    ]);
    expect([...session.source.get().busy]).toEqual([
      ScreenSession.key(LIST, 'create', 'a'),
      ScreenSession.key(LIST, 'create', 'b'),
    ]);
  });

  it('новая подписка после ухода видит занятое', () => {
    const stub = stubPage();
    const session = ScreenSession.of(stub.page);
    session.source.subscribe(() => {})();
    void session.press(row('1'));

    const seen: string[][] = [];
    ScreenSession.of(stub.page).source.subscribe((value) =>
      seen.push([...value.busy]),
    );

    expect(seen).toEqual([
      [ScreenSession.key(LIST, 'complete', { taskId: '1' })],
    ]);
  });

  it('«Да» занимает действие вопроса', () => {
    const stub = stubPage(region('ready', { confirm: question }));
    const session = ScreenSession.of(stub.page);

    void session.confirm();
    void session.confirm();

    expect(stub.calls).toEqual([['confirm']]);
    expect([...session.source.get().busy]).toEqual([
      ScreenSession.key(LIST, 'completeSelected'),
    ]);
  });
});

describe('ScreenSession — «Отмена»', () => {
  const asked = region('ready', { confirm: question });

  it('вопрос убран и не возвращается ни с оповещением, ни с нажатием', async () => {
    const stub = stubPage(asked);
    const session = ScreenSession.of(stub.page);

    session.decline();
    expect(session.source.get().state.confirm).toBeUndefined();
    stub.change({ ...asked });
    expect(session.source.get().state.confirm).toBeUndefined();

    // Клиент держит прежний вопрос, пока не ответил на следующее действие.
    const next = session.press(row('1'));
    expect(session.source.get().state.confirm).toBeUndefined();
    stub.answer();
    await next;
    expect(session.source.get().state.confirm).toBeUndefined();
  });

  it('пока «Да» в пути, «Отмена» ничего не делает; после ответа — убирает', async () => {
    const stub = stubPage(asked);
    const session = ScreenSession.of(stub.page);
    const yes = session.confirm();

    expect(session.decline()).toBe(false);
    expect(session.source.get().state.confirm).toEqual(question);

    stub.answer();
    await yes;
    expect(session.decline()).toBe(true);
    expect(session.source.get().state.confirm).toBeUndefined();
  });

  it('спросили заново — вопрос виден', async () => {
    const stub = stubPage(asked);
    const session = ScreenSession.of(stub.page);
    session.decline();

    const next = session.send(form);
    stub.answer(undefined, { kind: 'confirm' });
    await next;

    expect(session.source.get().state.confirm).toEqual(question);
  });

  it('вопроса в области не стало — следующий виден', () => {
    const stub = stubPage(asked);
    const session = ScreenSession.of(stub.page);
    session.decline();

    stub.change(region('ready'));
    stub.change(asked);

    expect(session.source.get().state.confirm).toEqual(question);
  });
});

describe('ScreenSession — значение источника', () => {
  it('без событий get() отдаёт тот же объект; подписчик получает его сразу', () => {
    const { page } = stubPage();
    const { source } = ScreenSession.of(page);
    const seen: unknown[] = [];

    source.subscribe((value) => seen.push(value));

    expect(source.get()).toBe(source.get());
    expect(seen).toEqual([source.get()]);
  });
});

describe('ScreenSession.check — «Проверить» (D-UI-248)', () => {
  it('зовёт check страницы и отдаёт исход для фокуса', async () => {
    const stub = stubPage(region('ready', { check: true }));

    const done = ScreenSession.of(stub.page).check();
    stub.answer();

    expect(await done).toEqual({ kind: 'changed' });
    expect(stub.calls).toEqual([['check']]);
  });

  it('«Обновить» — тот же check страницы', async () => {
    const stub = stubPage(region('ready', { catchUp: true }));

    const done = ScreenSession.of(stub.page).check();
    stub.answer();

    expect(await done).toEqual({ kind: 'changed' });
    expect(stub.calls).toEqual([['check']]);
  });

  it('без признака, пока читается и на прежнем экране — не уходит', async () => {
    const plain = stubPage();
    await ScreenSession.of(plain.page).check();
    const reading = stubPage(
      region('ready', { check: true, refreshing: true }),
    );
    await ScreenSession.of(reading.page).check();
    const past = stubPage(region('ready', { check: true }));
    const session = ScreenSession.of(past.page);
    past.change(region('loading'));
    await session.check();

    expect([plain.calls, reading.calls, past.calls]).toEqual([[], [], []]);
  });
});
