import { describe, expect, test } from 'bun:test';
import { testUuid, useTempDir } from 'dmg-core/testing';
import type { ExampleUser } from 'dmg-core/testing/example';
import type { AddressJson, UiFault } from 'dmg-ui';
import type { UcDispatch, UcRequest } from 'dmg-ui/server';
import type { PageInboxEntry, PageViewState } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import type { RegionModel } from '../../../frontend/web-kit/region-model.types';
import { ASSIGNED_ID, CARD_ID, TaskCardScreenDef } from '../../../platform/ui';
import { exampleWebViews } from '../example-web-views';
import {
  type ExampleTab,
  exampleWorld,
  flush,
  openTab,
  personOf,
  settle,
  submissionOf,
  TOKEN_ANNA,
  TOKEN_BORIS,
} from '../testing/example-world';
import { completed } from './expected';
import { type GesturePort, Gestures } from './gestures';
import { InboxModel } from './inbox-model';
import { RegionFrame } from './region-frame';

// Жесты и действия человека на настоящем клиенте над сервером в памяти:
// открыть, выполнить с итогом до ответа, отметить, форма, подтверждение,
// ссылка. Ответ сервера удерживает подставной бэкенд вызова UC: ожидание —
// событием «вызов дошёл до сервера», без таймеров.

const tmp = useTempDir('example-web-gestures-');

const EXPECTING = 'Ждём ответа…';

/**
 * Бэкенд вызова UC с удержанием: `hold(uc)` — следующий вызов этого UC ждёт
 * `release(uc)`, остальные идут сразу; `arrived(uc)` — вызов дошёл до сервера.
 */
class GatedDispatch implements UcDispatch<ExampleUser> {
  readonly calls: string[] = [];
  /** Вызовы UC с ключом запроса: по нему видно, какой ключ формы дошёл до сервера. */
  readonly requests: { uc: string; requestId: string | undefined }[] = [];
  private readonly held = new Set<string>();
  private readonly gates = new Map<string, PromiseWithResolvers<void>>();
  private readonly waiters = new Map<string, PromiseWithResolvers<void>>();

  constructor(private readonly inner: UcDispatch<ExampleUser>) {}

  hold(uc: string): void {
    this.held.add(uc);
    this.gates.set(uc, Promise.withResolvers<void>());
  }

  release(uc: string): void {
    this.gates.get(uc)?.resolve();
  }

  arrived(uc: string): Promise<void> {
    return this.waiter(uc).promise;
  }

  async dispatch(request: UcRequest<ExampleUser>) {
    const name = request.uc.name;
    this.calls.push(name);
    const cause = request.trace.toJSON().cause;
    this.requests.push({
      uc: name,
      requestId: cause.kind === 'request' ? cause.requestId : undefined,
    });
    if (this.held.delete(name)) {
      this.waiter(name).resolve();
      await this.gates.get(name)?.promise;
    }
    return this.inner.dispatch(request);
  }

  count(uc: string): number {
    return this.calls.filter((name) => name === uc).length;
  }

  private waiter(uc: string): PromiseWithResolvers<void> {
    const found = this.waiters.get(uc);
    if (found !== undefined) return found;
    const created = Promise.withResolvers<void>();
    this.waiters.set(uc, created);
    return created;
  }
}

/** Мир с удерживающим бэкендом; `gate` доступен до первого вызова. */
const gatedWorld = () => {
  let gate: GatedDispatch | undefined;
  const w = exampleWorld(tmp().path, (inner) => {
    gate = new GatedDispatch(inner);
    return gate;
  });
  if (gate === undefined) throw new Error('бэкенд не создан');
  return { w, gate };
};

/** Название и ревизия задач списка человека как видит их `main`. */
const tasksOf = (state: PageViewState) => {
  const data = v.parse(
    v.object({
      tasks: v.array(
        v.object({ uuid: v.string(), title: v.string(), status: v.string() }),
      ),
    }),
    state.view?.data,
  );
  return data.tasks;
};

const revisionOf = (state: PageViewState): number => {
  const revision = state.view?.revision;
  if (revision === undefined) throw new Error('нет вида');
  return revision;
};

const statusOf = (state: PageViewState): unknown =>
  v.parse(v.object({ status: v.string() }), state.view?.data).status;

/** Вкладка Анны: список в `main`, задачи по названиям созданы, карточка первой — в `side`. */
const annaWith = async (
  w: ReturnType<typeof exampleWorld>,
  titles: string[],
  faults?: (fault: UiFault) => void,
) => {
  const tab = await openTab(w, TOKEN_ANNA, 'a', faults);
  await tab.client.route('/');
  for (const title of titles) {
    await tab.client.submit('main', 'create', { title });
  }
  await settle(w, tab);
  return tab;
};

const reporting = () => {
  const reports: string[] = [];
  return { reports, report: (text: string) => reports.push(text) };
};

/** Карточка задачи `title` в `side` вкладки: адрес по uuid строки списка. */
const cardOf = async (tab: ExampleTab, title: string) => {
  const row = tasksOf(tab.client.region('main')).find((t) => t.title === title);
  if (row === undefined) throw new Error(`нет задачи ${title}`);
  const g = new Gestures(tab.client, () => {});
  await g.openTask(row.uuid, revisionOf(tab.client.region('main')));
  return row.uuid;
};

const frameOf = (tab: ExampleTab, region: 'main' | 'side' | 'modal') =>
  new RegionFrame().next(tab.client.region(region));

const everythingDisabled = (model: RegionModel): boolean => {
  const body = model.body;
  if (body?.kind !== 'card') return false;
  return (
    !body.draggable &&
    !body.dropEnabled &&
    body.actions.every((action) => !action.enabled) &&
    body.forms.every((form) => !form.enabled && !form.available)
  );
};

describe('Gestures.openTask — открыть карточку', () => {
  test('из main: moved, карточка в side, список на месте', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');
    const { reports, report } = reporting();
    const g = new Gestures(a.client, report);

    const outcome = await g.openTask(
      row.uuid,
      revisionOf(a.client.region('main')),
    );

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(a.client.region('side').view?.screen).toBe(CARD_ID);
    expect(a.client.region('main').view?.screen).not.toBe(CARD_ID);
    expect(reports).toEqual([]);
  });

  test('устаревшая ревизия: stale и заметка, карточка не открыта', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');
    const g = new Gestures(a.client, () => {});

    const outcome = await g.openTask(
      row.uuid,
      revisionOf(a.client.region('main')) - 1,
    );

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(a.client.region('main').note).toBeTruthy();
    expect(a.client.region('side').status).toBe('empty');
  });
});

describe('Gestures.completeTask — выполнить с итогом до ответа', () => {
  const opened = async () => {
    const { w, gate } = gatedWorld();
    const faults: UiFault[] = [];
    const a = await annaWith(w, ['Хлеб'], (fault) => faults.push(fault));
    await cardOf(a, 'Хлеб');
    await settle(w, a);
    const { reports, report } = reporting();
    return {
      w,
      gate,
      a,
      faults,
      reports,
      g: new Gestures(a.client, report),
    };
  };

  test('сразу после вызова, до ответа: expected, данные — «выполнена», модель — «выполнена» и «Ждём ответа…», управление отключено', async () => {
    const { gate, a, g } = await opened();
    gate.hold('completeTask');

    const acting = g.completeTask('side', revisionOf(a.client.region('side')));

    const state = a.client.region('side');
    expect(state.expected).toBe(true);
    expect(statusOf(state)).toBe('done');
    const model = frameOf(a, 'side');
    expect(model.marks).toEqual([EXPECTING]);
    expect(model.busy).toBe(true);
    expect(model.body).toMatchObject({ kind: 'card', done: true });
    expect(everythingDisabled(model)).toBe(true);
    await gate.arrived('completeTask');
    gate.release('completeTask');
    await acting;
  });

  test('после ответа: expected нет, ревизия выросла, данные сервера «выполнена»', async () => {
    const { w, gate, a, g } = await opened();
    const before = revisionOf(a.client.region('side'));
    gate.hold('completeTask');

    const acting = g.completeTask('side', before);
    await gate.arrived('completeTask');
    gate.release('completeTask');
    const outcome = await acting;

    expect(outcome).toMatchObject({ kind: 'stayed' });
    const state = a.client.region('side');
    expect(state.expected).toBeUndefined();
    expect(revisionOf(state)).toBeGreaterThan(before);
    expect(statusOf(state)).toBe('done');
    await settle(w, a);
    expect(frameOf(a, 'side').marks).toEqual([]);
  });

  test('итог проходит схему данных экрана: сбоев клиента нет', async () => {
    const { gate, a, g, faults } = await opened();
    gate.hold('completeTask');

    const acting = g.completeTask('side', revisionOf(a.client.region('side')));
    await gate.arrived('completeTask');
    gate.release('completeTask');
    await acting;

    expect(faults).toEqual([]);
  });

  test('второе действие, пока ждём: unavailable disabled, вызова на сервер нет', async () => {
    const { gate, a, g } = await opened();
    gate.hold('completeTask');
    const rev = revisionOf(a.client.region('side'));

    const first = g.completeTask('side', rev);
    await gate.arrived('completeTask');
    const second = await g.completeTask('side', rev);

    expect(second).toMatchObject({ kind: 'unavailable', reason: 'disabled' });
    gate.release('completeTask');
    await first;
    expect(gate.count('completeTask')).toBe(1);
  });

  test('пока ждём, локальное действие main и соседняя область работают', async () => {
    const { gate, a, g } = await opened();
    gate.hold('completeTask');
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');

    const first = g.completeTask('side', revisionOf(a.client.region('side')));
    await gate.arrived('completeTask');
    const toggled = await g.toggleTask(row.uuid);

    expect(toggled).toMatchObject({ kind: 'changed' });
    expect(frameOf(a, 'main').busy).toBe(false);
    gate.release('completeTask');
    await first;
  });
});

describe('completed — ожидаемый итог карточки', () => {
  test('данные карточки со статусом «выполнена»; полученные данные не меняются', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    await cardOf(a, 'Хлеб');
    const view = a.client.region('side').view;
    if (view === undefined) throw new Error('нет вида');
    const before = JSON.stringify(view);

    const result = completed(view);

    expect(result).toMatchObject({ title: 'Хлеб', status: 'done' });
    expect(v.safeParse(TaskCardScreenDef.data, result).success).toBe(true);
    expect(JSON.stringify(view)).toBe(before);
  });
});

describe('Gestures.completeTask — отказ: вторая вкладка выполнила раньше', () => {
  test('наложения нет, заметка отказа, данные сервера «выполнена»; итог и заметка отказа вместе не показаны', async () => {
    const { w, gate } = gatedWorld();
    const first = await annaWith(w, ['Хлеб']);
    await cardOf(first, 'Хлеб');
    const second = await openTab(w, TOKEN_ANNA, 'a2');
    await second.client.route('/');
    await cardOf(second, 'Хлеб');
    await settle(w, first, second);
    const log: PageViewState[] = [];
    first.client.source('side').subscribe((state) => log.push(state));
    const g = new Gestures(first.client, () => {});
    gate.hold('completeTask');

    const acting = g.completeTask(
      'side',
      revisionOf(first.client.region('side')),
    );
    await gate.arrived('completeTask');
    const other = await second.client.submit('side', 'complete', {});
    expect(other).toMatchObject({ kind: 'stayed' });
    gate.release('completeTask');
    const outcome = await acting;
    await settle(w, first, second);

    expect(outcome).toMatchObject({ kind: 'refused' });
    const state = first.client.region('side');
    expect(state.expected).toBeUndefined();
    expect(statusOf(state)).toBe('done');
    expect(state.note).toBeTruthy();
    expect(log.some((entry) => entry.expected === true)).toBe(true);
    expect(
      log.some((entry) => entry.expected === true && entry.note !== undefined),
    ).toBe(false);
    expect(frameOf(first, 'side').marks).toEqual([]);
  });
});

describe('Gestures.toggleTask — отметка по uuid', () => {
  test('две задачи с одним названием: отмечена только вторая', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Сыр', 'Сыр']);
    const rows = tasksOf(a.client.region('main'));
    const second = rows[1];
    expect(rows.map((row) => row.title)).toEqual(['Сыр', 'Сыр']);
    if (second === undefined) throw new Error('нет второй строки');
    const g = new Gestures(a.client, () => {});

    const outcome = await g.toggleTask(second.uuid);

    expect(outcome).toMatchObject({ kind: 'changed' });
    const model = frameOf(a, 'main');
    expect(model.body?.kind).toBe('list');
    if (model.body?.kind === 'list') {
      expect(model.body.rows.map((row) => row.selected)).toEqual([false, true]);
    }
  });

  test('повторная отметка снимает выбор', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');
    const g = new Gestures(a.client, () => {});

    await g.toggleTask(row.uuid);
    await g.toggleTask(row.uuid);

    const model = frameOf(a, 'main');
    if (model.body?.kind === 'list') {
      expect(model.body.rows.map((r) => r.selected)).toEqual([false]);
    } else {
      throw new Error('ожидался список');
    }
  });

  test('без связи: unavailable и заметка в области', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');
    const g = new Gestures(a.client, () => {});
    a.end.close();
    await flush();

    const outcome = await g.toggleTask(row.uuid);

    expect(a.client.region('main').stale).toBe('offline');
    expect(outcome).toMatchObject({ kind: 'unavailable' });
    expect(a.client.region('main').note).toBeTruthy();
  });
});

describe('Gestures — формы и подтверждение', () => {
  test('submitForm: создание — выход created, список с задачей и заметкой «Задача создана»', async () => {
    const { w } = gatedWorld();
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');
    const g = new Gestures(a.client, () => {});

    const outcome = await g.submitForm(
      'main',
      'create',
      submissionOf({ title: 'Хлеб' }),
    );

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(a.client.region('main').note).toBe('Задача создана');
    expect(tasksOf(a.client.region('main')).map((t) => t.title)).toEqual([
      'Хлеб',
    ]);
  });

  test('пустое название: rejected; исход в форму кадра — замечание у поля, введённое и ключ прежние, задач нет', async () => {
    const { w } = gatedWorld();
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');
    const g = new Gestures(a.client, () => {});
    const frame = new RegionFrame();
    frame.next(a.client.region('main'));
    const page = frame.pageOf('create');
    if (page === undefined) throw new Error('нет формы create');
    page.form?.bind('title').onInput('');
    const key = page.form?.toJSON().requestId;

    const outcome = await g.submitForm(
      'main',
      'create',
      submissionOf({ title: '' }),
    );
    if (outcome === undefined) throw new Error('нет исхода');
    frame.settle(page, outcome);

    expect(outcome).toMatchObject({ kind: 'rejected' });
    const field = frame.formOf('create')?.fields[0];
    expect(field?.value).toBe('');
    expect(field?.issues).toContain('Название не может быть пустым');
    expect(frame.pageOf('create')?.form?.toJSON().requestId).toBe(key);
    expect(tasksOf(a.client.region('main'))).toEqual([]);
  });

  test('ключ формы доходит до сервера как есть: requestId вызова UC — ключ отправки', async () => {
    const { w, gate } = gatedWorld();
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');
    const g = new Gestures(a.client, () => {});

    await g.submitForm(
      'main',
      'create',
      submissionOf({ title: 'Хлеб' }, 'form-key-1'),
    );

    expect(gate.requests.find((call) => call.uc === 'createTask')).toEqual({
      uc: 'createTask',
      requestId: 'form-key-1',
    });
  });

  test('«Выполнить выбранные»: вопрос в модели, затем confirm — задача выполнена', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const row = tasksOf(a.client.region('main'))[0];
    if (row === undefined) throw new Error('нет строки');
    const g = new Gestures(a.client, () => {});
    await g.toggleTask(row.uuid);

    const asked = await g.runAction(
      'main',
      'completeSelected',
      revisionOf(a.client.region('main')),
    );

    expect(asked).toMatchObject({ kind: 'confirm' });
    const question = frameOf(a, 'main').confirm;
    expect(question?.action).toBe('completeSelected');
    expect(question?.label).toBeTruthy();

    const done = await g.confirm('main');

    expect(done).toMatchObject({ kind: 'stayed' });
    expect(tasksOf(a.client.region('main'))[0]?.status).toBe('done');
    expect(frameOf(a, 'main').confirm).toBeUndefined();
  });

  test('runAction без полей: «Дальше» — переход на следующую страницу', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб', 'Молоко', 'Сыр']);
    const g = new Gestures(a.client, () => {});

    const outcome = await g.runAction(
      'main',
      'next',
      revisionOf(a.client.region('main')),
    );

    expect(outcome).toMatchObject({ kind: 'moved' });
    expect(a.client.region('main').address).toMatchObject({
      params: { page: 1 },
    });
  });
});

describe('Gestures — ссылки и закрытие', () => {
  test('openLink ссылки уведомления: окно modal, «Назначенные мне»', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const g = new Gestures(a.client, () => {});
    const link: AddressJson = { screen: ASSIGNED_ID, params: {} };

    await g.openLink(link);

    expect(a.client.region('modal').view?.screen).toBe(ASSIGNED_ID);
  });

  test('closeRegion(side): область пуста', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    await cardOf(a, 'Хлеб');
    const g = new Gestures(a.client, () => {});

    g.closeRegion('side');
    await settle(w, a);

    expect(a.client.region('side').status).toBe('empty');
  });

  test('follow: переход внутри страницы по пути — «Назначенные мне» в main', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, []);
    const g = new Gestures(a.client, () => {});

    await g.follow('/assigned');

    expect(a.client.region('main').view?.screen).toBe(ASSIGNED_ID);
  });
});

describe('Gestures — делегирование порту клиента', () => {
  /** Аргументы без хвоста из `undefined`: необязательный аргумент не передан или передан пустым — одно и то же. */
  const trimmed = (args: unknown[]): unknown[] => {
    const copy = [...args];
    while (copy.length > 0 && copy[copy.length - 1] === undefined) copy.pop();
    return copy;
  };

  /** Порт, записывающий вызовы: имя и аргументы. */
  const recording = () => {
    const calls: [string, ...unknown[]][] = [];
    const answer = { kind: 'stayed', revision: 1 };
    const method =
      (name: string) =>
      async (...args: unknown[]) => {
        calls.push([name, ...trimmed(args)]);
        return answer;
      };
    const port = {
      submitInput: method('submitInput'),
      submit: method('submit'),
      local: method('local'),
      confirm: method('confirm'),
      close: (...args: unknown[]) => {
        calls.push(['close', ...trimmed(args)]);
      },
      retry: method('retry'),
      openLink: method('openLink'),
      route: method('route'),
    } as unknown as GesturePort;
    return { calls, port };
  };

  const ID = testUuid(7);

  test('openTask: submitInput main/open со значением варианта и ревизией, без итога', async () => {
    const { calls, port } = recording();

    await new Gestures(port, () => {}).openTask(ID, 3);

    expect(calls).toEqual([['submitInput', 'main', 'open', { taskId: ID }, 3]]);
  });

  test('completeTask: submitInput complete без входа, с ревизией и итогом «выполнена»', async () => {
    const { calls, port } = recording();

    await new Gestures(port, () => {}).completeTask('side', 4);

    expect(calls).toHaveLength(1);
    const [name, region, action, input, revision, expected] = calls[0] ?? [];
    expect([name, region, action, input, revision]).toEqual([
      'submitInput',
      'side',
      'complete',
      undefined,
      4,
    ]);
    expect(typeof expected).toBe('function');
  });

  test('toggleTask: local main/toggle по uuid', async () => {
    const { calls, port } = recording();

    await new Gestures(port, () => {}).toggleTask(ID);

    expect(calls).toEqual([['local', 'main', 'toggle', { taskId: ID }]]);
  });

  test('toggleTask(uuid, modal): local в области modal, не в main', async () => {
    const { calls, port } = recording();

    await new Gestures(port, () => {}).toggleTask(ID, 'modal');

    expect(calls).toEqual([['local', 'modal', 'toggle', { taskId: ID }]]);
  });

  test('submitForm: submit с готовым входом формы, ревизией и ключом отправки; ключа правки без версии нет', async () => {
    const { calls, port } = recording();
    const g = new Gestures(port, () => {});

    await g.submitForm(
      'main',
      'create',
      submissionOf({ title: 'Хлеб' }, 'k-1'),
      5,
    );

    expect(calls).toEqual([
      ['submit', 'main', 'create', { title: 'Хлеб' }, 5, { requestId: 'k-1' }],
    ]);
  });

  test('submitForm: версия правки из формы уходит в meta вместе с ключом', async () => {
    const { calls, port } = recording();
    const g = new Gestures(port, () => {});

    await g.submitForm(
      'side',
      'assign',
      { ...submissionOf({ assigneeId: ID }, 'k-2'), expectedVersion: 3 },
      7,
    );

    expect(calls).toEqual([
      [
        'submit',
        'side',
        'assign',
        { assigneeId: ID },
        7,
        { requestId: 'k-2', expectedVersion: 3 },
      ],
    ]);
  });

  test('runAction: действие без полей — submit с пустым входом и ревизией, без ключа формы', async () => {
    const { calls, port } = recording();

    await new Gestures(port, () => {}).runAction('main', 'next', 2);

    expect(calls).toEqual([['submit', 'main', 'next', {}, 2]]);
  });

  test('confirm, closeRegion, retry, openLink, follow', async () => {
    const { calls, port } = recording();
    const g = new Gestures(port, () => {});
    const link: AddressJson = { screen: ASSIGNED_ID, params: {} };

    await g.confirm('main');
    g.closeRegion('modal');
    await g.retry('side');
    await g.openLink(link);
    await g.follow('/assigned');

    expect(calls).toEqual([
      ['confirm', 'main'],
      ['close', 'modal'],
      ['retry', 'side'],
      ['openLink', link],
      ['route', '/assigned'],
    ]);
  });
});

describe('Gestures — бросок порта', () => {
  const SECRET = 'секрет Хлеб http://localhost/x?token=abc';

  /** Порт, у которого каждый вызов бросает (синхронно) или отклоняется. */
  const failing = (mode: 'throw' | 'reject'): GesturePort => {
    const boom = (): never => {
      throw new Error(SECRET);
    };
    const reject = () => Promise.reject(new Error(SECRET));
    const fail = mode === 'throw' ? boom : reject;
    return {
      submitInput: fail,
      submit: fail,
      local: fail,
      confirm: fail,
      close: mode === 'throw' ? boom : () => {},
      retry: fail,
      openLink: fail,
      route: fail,
    } as unknown as GesturePort;
  };

  for (const mode of ['throw', 'reject'] as const) {
    test(`порт ${mode === 'throw' ? 'бросает' : 'отклоняется'}: жест не бросает наружу, report — фиксированная строка без данных`, async () => {
      const { reports, report } = reporting();
      const g = new Gestures(failing(mode), report);
      const id = testUuid(7);

      await g.openTask(id, 1);
      await g.completeTask('side', 1);
      await g.toggleTask(id);
      await g.submitForm('main', 'create', submissionOf({ title: 'Хлеб' }));
      await g.runAction('main', 'next', 1);
      await g.confirm('main');
      await g.retry('side');
      await g.openLink({ screen: ASSIGNED_ID, params: {} });
      await g.follow('/assigned');
      if (mode === 'throw') g.closeRegion('side');

      expect(reports.length).toBeGreaterThanOrEqual(9);
      for (const text of reports) {
        expect(text).toBeTruthy();
        expect(text).not.toContain('Хлеб');
        expect(text).not.toContain('localhost');
        expect(text).not.toContain('секрет');
      }
    });
  }
});

describe('InboxModel.of — входящие', () => {
  test('назначение: текст «Тебе назначена задача: Хлеб» и ссылка на «Назначенные мне»', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await cardOf(a, 'Хлеб');
    await a.client.submit('side', 'assign', {
      assigneeId: personOf('boris').uuid,
    });
    await settle(w, a, b);
    const entries = b.client.inbox().get();

    const items = InboxModel.of(entries, exampleWebViews());

    expect(items).toHaveLength(1);
    expect(items[0]?.text).toBe('Тебе назначена задача: Хлеб');
    expect(items[0]?.links).toEqual([{ screen: ASSIGNED_ID, params: {} }]);
    // Кнопка-ссылка уведомления — подпись из Def, адрес из данных (D-UI-168).
    expect(items[0]?.outlinks).toEqual([
      {
        label: 'Открыть задачу',
        href: expect.stringMatching(/^https:\/\/example\.org\/tasks\//),
      },
    ]);
  });

  const entry = (over: Partial<PageInboxEntry>): PageInboxEntry => ({
    notification: 'exampleUi/todo/taskAssigned',
    data: { title: 'Хлеб' },
    links: [],
    ...over,
  });

  test('кнопки-ссылки записи — LinkModel: безопасный адрес — href, небезопасный — только подпись; нет ссылок — []', () => {
    const items = InboxModel.of(
      [
        entry({
          outlinks: [
            {
              name: 'details',
              label: 'Открыть задачу',
              link: 'https://example.org/tasks/1',
            },
            { name: 'bad', label: 'Плохая', link: 'javascript:alert(1)' },
          ],
        }),
        entry({}),
      ],
      exampleWebViews(),
    );

    expect(items.map((item) => item.outlinks)).toStrictEqual([
      [
        { label: 'Открыть задачу', href: 'https://example.org/tasks/1' },
        { label: 'Плохая' },
      ],
      [],
    ]);
  });

  test('неизвестный id уведомления — «Уведомление не показано»', () => {
    const items = InboxModel.of(
      [entry({ notification: 'нет/такого' })],
      exampleWebViews(),
    );

    expect(items.map((item) => item.text)).toEqual(['Уведомление не показано']);
  });

  test('данные не по схеме — «Уведомление не показано», бросок не уходит наружу', () => {
    const items = InboxModel.of(
      [entry({ data: { title: 5 } })],
      exampleWebViews(),
    );

    expect(items.map((item) => item.text)).toEqual(['Уведомление не показано']);
  });

  test('новая запись — новый список; прежний не меняется', () => {
    const first = entry({});
    const second = entry({
      notification: 'exampleUi/todo/taskCompleted',
      data: { title: 'Молоко' },
    });

    const one = InboxModel.of([first], exampleWebViews());
    const two = InboxModel.of([first, second], exampleWebViews());

    expect(two).not.toBe(one);
    expect(one).toHaveLength(1);
    expect(two.map((item) => item.text)).toEqual([
      'Тебе назначена задача: Хлеб',
      'Поручение выполнено: Молоко',
    ]);
  });
});

describe('Gestures.rowAction — кнопка строки', () => {
  test('«✅ Выполнить» второй строки: вход кнопки уходит как есть — выполнена задача своей строки, первая открыта', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб', 'Молоко']);
    const [first, second] = tasksOf(a.client.region('main'));
    if (first === undefined || second === undefined)
      throw new Error('строк нет');
    const { reports, report } = reporting();
    const g = new Gestures(a.client, report);

    const outcome = await g.rowAction(
      'main',
      { action: 'complete', input: { taskId: second.uuid } },
      revisionOf(a.client.region('main')),
    );
    await settle(w, a);

    expect(outcome).toMatchObject({ kind: 'stayed' });
    const statuses = Object.fromEntries(
      tasksOf(a.client.region('main')).map((t) => [t.uuid, t.status]),
    );
    expect(statuses).toEqual({ [first.uuid]: 'open', [second.uuid]: 'done' });
    expect(reports).toEqual([]);
  });

  test('устаревшая ревизия: stale и заметка, задача не выполнена', async () => {
    const { w } = gatedWorld();
    const a = await annaWith(w, ['Хлеб']);
    const [row] = tasksOf(a.client.region('main'));
    if (row === undefined) throw new Error('строк нет');
    const g = new Gestures(a.client, () => {});

    const outcome = await g.rowAction(
      'main',
      { action: 'complete', input: { taskId: row.uuid } },
      revisionOf(a.client.region('main')) - 1,
    );

    expect(outcome).toMatchObject({ kind: 'stale' });
    expect(a.client.region('main').note).toBeTruthy();
    expect(tasksOf(a.client.region('main'))[0]?.status).toBe('open');
  });

  test('сбой порта — undefined и фиксированная строка', async () => {
    const { reports, report } = reporting();
    const port = {
      submitInput: () => Promise.reject(new Error('секрет')),
    } as unknown as GesturePort;

    const outcome = await new Gestures(port, report).rowAction(
      'main',
      { action: 'complete', input: { taskId: 'x' } },
      1,
    );

    expect(outcome).toBeUndefined();
    expect(reports).toEqual(['Действие не выполнено']);
  });
});
