import { describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { type Address, AddressCodec, type AddressJson, UiAppDef } from 'dmg-ui';
import {
  ExampleUiSetDef,
  ProfileSummaryScreenDef,
  TaskCardScreenDef,
  TaskListScreenDef,
  UserCardScreenDef,
} from 'dmg-ui/example';
import type { PageInboxEntry, PageSession } from '../client/page-client.types';
import type { PageLeftAct } from '../client/page-left-acts.types';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageRouteDef } from '../url/page-route-def';
import type { PageNotes } from '../view/page-notes';
import type { PageViewState } from '../view/page-view-state.types';
import type { AppGiven, ModuleEntry } from './module.types';
import { ModuleShell, type ModuleShellSpec } from './module-shell';
import type { ModuleSlot } from './module-slot';

// Приложение, маршруты и размещения собраны здесь: каркасу пример не нужен.

const entry = (address: Address) => ({
  label: 'Вход',
  description: 'Вход тестового приложения.',
  address,
});

const APP = UiAppDef.define({
  name: 'shellPages',
  label: 'Страницы каркаса',
  description: 'Учебный набор для правил каркаса.',
  set: ExampleUiSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: entry(TaskListScreenDef.at({ page: 0 })),
    user: entry(
      UserCardScreenDef.at({ userId: '00000000-0000-4000-8000-000000000001' }),
    ),
    profile: entry(ProfileSummaryScreenDef.at({})),
  },
});

/** Входы модулей по именам: коду в этих тестах не быть загруженным. */
const modules = (...names: string[]) =>
  names.map(
    (name) => ({ passport: { name } }) as unknown as ModuleEntry<object>,
  );
const ALL = modules('todo', 'users', 'profile');

const route = (name: string, path: string, entryName: string) =>
  PageRouteDef.define({
    name,
    label: 'Раздел',
    description: 'Раздел тестового приложения.',
    visible: true,
    path,
    entry: entryName,
  });

const SPEC = {
  app: APP,
  routes: [
    route('tasks', '/', 'start'),
    route('user', '/user', 'user'),
    route('profile', '/profile', 'profile'),
  ],
  placements: [{ screen: UserCardScreenDef, region: 'side' as const }],
};

const EMPTY: PageViewState = { status: 'empty', refreshing: false, issues: [] };
const json = new AddressCodec(APP.set);

/** Связь и контекст клиента: значение и слушатели. */
const session = (subject?: unknown) => {
  let value: PageSession = {
    link: 'online',
    context: {
      locale: 'ru',
      timeZone: 'UTC',
      readOnly: false,
      delegate: false,
      ...(subject === undefined ? {} : { subject }),
    },
  };
  const listeners = new Set<(session: PageSession) => void>();
  return {
    source: {
      get: () => value,
      subscribe: (listener: (session: PageSession) => void) => {
        listeners.add(listener);
        listener(value);
        return () => listeners.delete(listener);
      },
    },
    set: (next: Partial<PageSession>) => {
      value = { ...value, ...next };
      for (const listener of listeners) listener(value);
    },
  };
};

/** Тема системы: значение и слушатели. */
const themes = () => {
  let value: AppGiven['theme'] = 'light';
  const listeners = new Set<(theme: AppGiven['theme']) => void>();
  return {
    source: {
      get: () => value,
      subscribe: (listener: (theme: AppGiven['theme']) => void) => {
        listeners.add(listener);
        listener(value);
        return () => listeners.delete(listener);
      },
    },
    set: (next: AppGiven['theme']) => {
      value = next;
      for (const listener of listeners) listener(value);
    },
    listeners,
  };
};

/** Несделанное клиента: значение и слушатели. */
const leftovers = () => {
  let value: readonly PageLeftAct[] = [];
  const listeners = new Set<(acts: readonly PageLeftAct[]) => void>();
  return {
    source: {
      get: () => value,
      subscribe: (listener: (acts: readonly PageLeftAct[]) => void) => {
        listeners.add(listener);
        listener(value);
        return () => listeners.delete(listener);
      },
    },
    set: (next: readonly PageLeftAct[]) => {
      value = next;
      for (const listener of listeners) listener(value);
    },
    listeners,
  };
};

/** Входящие клиента: значение и слушатели. */
const inbox = () => {
  let value: readonly PageInboxEntry[] = [];
  const listeners = new Set<(entries: readonly PageInboxEntry[]) => void>();
  return {
    source: {
      get: () => value,
      subscribe: (listener: (entries: readonly PageInboxEntry[]) => void) => {
        listeners.add(listener);
        listener(value);
        return () => listeners.delete(listener);
      },
    },
    set: (next: readonly PageInboxEntry[]) => {
      value = next;
      for (const listener of listeners) listener(value);
    },
  };
};

/** Слова уведомлений, которые никто не спросит. */
const noWords = () => new Promise<PageNotes>(() => {});

const NOTE: PageInboxEntry = {
  notification: 'exampleUi/todo/taskAssigned',
  data: { title: 'Хлеб' },
  links: [{ screen: 'exampleUi/users/userCard', params: {} }],
};

const LEFT: PageLeftAct = {
  region: 'main',
  address: { screen: 'exampleUi/todo/taskList', params: { page: 0 } },
  screen: 'Мои задачи',
  action: 'Выполнить',
  text: 'Не выполнено',
};

const shell = (
  subject?: unknown,
  client: Partial<ModuleShellSpec<object>['client']> = {},
  over: Partial<
    Pick<ModuleShellSpec<object>, 'app' | 'entries' | 'routes' | 'placements'>
  > = {},
) => {
  const link = session(subject);
  const theme = themes();
  const left = leftovers();
  const notes = inbox();
  const calls: unknown[] = [];
  const states = new Map<string, PageViewState>();
  const listeners = new Map<string, Set<(state: PageViewState) => void>>();
  let now = Date.UTC(2026, 11, 29, 19, 5);
  const made = new ModuleShell<object>({
    ...SPEC,
    now: () => now,
    client: {
      route: async (url: string) => {
        calls.push(['route', url]);
      },
      openLink: async (address: AddressJson) => {
        calls.push(['openLink', address]);
      },
      retry: async (region) => {
        calls.push(['retry', region]);
      },
      close: (region) => calls.push(['close', region]),
      session: () => link.source,
      leftActs: () => left.source,
      openLeft: async (act) => {
        calls.push(['openLeft', act]);
      },
      forgetLeft: (act) => {
        calls.push(['forgetLeft', act]);
      },
      inbox: () => notes.source,
      forgetNote: (entry) => {
        calls.push(['forgetNote', entry]);
        notes.set(notes.source.get().filter((each) => each !== entry));
      },
      source: (region) => ({
        get: () => states.get(region) ?? EMPTY,
        subscribe: (listener) => {
          const heard = listeners.get(region) ?? new Set();
          listeners.set(region, heard.add(listener));
          listener(states.get(region) ?? EMPTY);
          return () => heard.delete(listener);
        },
      }),
      ...client,
    },
    entries: ALL,
    notes: () => {
      calls.push(['notes']);
      return noWords();
    },
    theme: theme.source,
    fault: (module) =>
      calls.push(module === undefined ? ['fault'] : ['fault', module]),
    ...over,
  });
  return {
    made,
    calls,
    link,
    theme,
    left,
    notes,
    later: (minutes: number) => {
      now += minutes * 60_000;
    },
    change: (region: string, state: PageViewState) => {
      states.set(region, state);
      for (const listener of listeners.get(region) ?? []) listener(state);
    },
  };
};

describe('ModuleShell — каркас страницы', () => {
  it('«Повторить» без связи не открывает: ждёт связи', async () => {
    const { made, calls, link, change } = shell();
    made.watch(() => {});
    change('main', { ...EMPTY, note: 'Не вышло', failed: true });

    link.set({ link: 'offline' });
    await made.retry('main');
    expect(calls).toEqual([]);

    link.set({ link: 'online' });
    await made.retry('main');
    expect(calls).toEqual([['retry', 'main']]);
  });

  it('«Повторить» отвечает, осталась ли область на том же экране', async () => {
    const at = (page: number): PageViewState => ({
      ...EMPTY,
      status: 'loading',
      address: json.encode(TaskListScreenDef.at({ page })),
    });
    let state: PageViewState = EMPTY;
    let ends: PageViewState = EMPTY;
    const { made } = shell(undefined, {
      retry: async () => {
        state = at(0);
        await Promise.resolve();
        state = ends;
      },
      source: () => ({ get: () => state, subscribe: () => () => {} }),
    });

    ends = at(0);
    expect(await made.retry('main')).toBe(true);
    ends = at(1);
    expect(await made.retry('main')).toBe(false);
    ends = EMPTY;
    expect(await made.retry('main')).toBe(true);
  });

  it('переход по адресу раздела без размещения — шаг страницы', async () => {
    const { made, calls } = shell();

    await made.follow('/profile');

    expect(calls).toEqual([['route', '/profile']]);
  });

  it('раздел с размещением открывается в своей области', async () => {
    const { made, calls } = shell();

    await made.follow('/user');

    expect(calls).toEqual([
      [
        'openLink',
        json.encode(
          UserCardScreenDef.at({
            userId: '00000000-0000-4000-8000-000000000001',
          }),
        ),
      ],
    ]);
  });

  it('размещения не заданы — всегда шаг страницы', async () => {
    const calls: unknown[] = [];
    const bare = new ModuleShell<object>({
      app: SPEC.app,
      routes: SPEC.routes,
      client: {
        route: async (url: string) => {
          calls.push(['route', url]);
        },
        openLink: async () => {
          calls.push(['openLink']);
        },
        retry: async () => {},
        close: () => {},
        session: () => session().source,
        leftActs: () => leftovers().source,
        openLeft: async () => {},
        forgetLeft: () => {},
        inbox: () => inbox().source,
        forgetNote: () => {},
        source: () => ({ get: () => EMPTY, subscribe: () => () => {} }),
      },
      entries: [],
      notes: noWords,
      now: () => 0,
      theme: themes().source,
      fault: () => calls.push(['fault']),
    });

    await bare.follow('/user');

    expect(calls).toEqual([['route', '/user']]);
  });

  it('отказ перехода не бросает, а попадает в журнал', async () => {
    const calls: string[] = [];
    const made = new ModuleShell<object>({
      ...SPEC,
      client: {
        route: () => Promise.reject(new Error('нет кода')),
        openLink: async () => {},
        retry: async () => {},
        close: () => {},
        session: () => session().source,
        leftActs: () => leftovers().source,
        openLeft: async () => {},
        forgetLeft: () => {},
        inbox: () => inbox().source,
        forgetNote: () => {},
        source: () => ({ get: () => EMPTY, subscribe: () => () => {} }),
      },
      entries: [],
      notes: noWords,
      theme: themes().source,
      fault: () => calls.push('fault'),
      now: () => 0,
    });

    await made.follow('/profile');

    expect(calls).toEqual(['fault']);
  });

  it('данное модуля — адрес области как URL страницы', () => {
    const { made } = shell();

    const at = made.at('main', json.encode(TaskListScreenDef.at({ page: 1 })));

    expect(at).toEqual({ kind: 'page', region: 'main', href: '/?page=1' });
  });

  it('данное приложения — из связи и контекста, смена доходит', () => {
    const { made, link } = shell({ uuid: 'u-1', roles: [] });
    const seen: unknown[] = [];
    made.app.subscribe((app) => seen.push(app));

    link.set({ link: 'offline' });

    const own = { delegate: false, subject: { uuid: 'u-1', roles: [] } };
    const app = { locale: 'ru', timeZone: 'UTC', theme: 'light', own };
    expect(seen).toEqual([
      { ...app, link: 'online', readOnly: false },
      { ...app, link: 'offline', readOnly: false },
    ]);
  });

  it('смена темы системы доходит до app, отписка снимает слушателя', () => {
    const { made, theme } = shell();
    const seen: string[] = [];
    const stop = made.app.subscribe((app) => seen.push(app.theme));

    theme.set('dark');
    stop();
    theme.set('light');

    expect(seen).toEqual(['light', 'dark']);
    expect(theme.listeners.size).toBe(0);
    expect(made.app.get().theme).toBe('light');
  });

  it('полоса областей: открыта ли и что стоит на месте', () => {
    const { made, change } = shell();
    let bars = made.bars();
    const stop = made.watch((next) => {
      bars = next;
    });
    expect(bars.map((bar) => [bar.region, bar.open, bar.closable])).toEqual([
      // `main` до первого адреса — очертания: место не пусто.
      ['main', true, false],
      ['side', false, true],
      ['modal', false, true],
    ]);

    change('main', { ...EMPTY, note: 'Не найдено' });
    change('side', {
      ...EMPTY,
      status: 'ready',
      note: 'скажет сам модуль',
    });

    expect(bars.map((bar) => bar.place.kind)).toEqual([
      'absent',
      'shown',
      'closed',
    ]);
    expect(bars[1]?.open).toBe(true);
    stop();
  });

  it('экран не открылся — «не открылось», а не «нет такой»', () => {
    const { made, change } = shell();

    change('side', { ...EMPTY, note: 'Экран не открылся', failed: true });

    expect(made.bars()[1]?.place).toEqual({ kind: 'failed' });
  });

  it('конец входа доходит до места области', () => {
    const { made, change } = shell();
    change('main', { ...EMPTY, status: 'loading' });
    const seen: (string | undefined)[] = [];
    made.watch((bars) => seen.push(bars[0]?.place.kind));
    seen.length = 0;

    made.signOut();

    expect(seen).toEqual(['signIn']);
  });

  it('очертания без задержки — пока main не показана в первый раз', () => {
    const { made, change } = shell();
    const first = () => made.bars().map((bar) => bar.first);
    expect(first()).toEqual([true, false, false]);

    change('main', { ...EMPTY, status: 'ready' });
    change('main', { ...EMPTY, status: 'loading' });

    expect(first()).toEqual([false, false, false]);
  });

  it('у области с адресом — путь его экрана, без адреса — нет', () => {
    const { made, change } = shell();

    change('main', {
      ...EMPTY,
      status: 'loading',
      address: json.encode(TaskListScreenDef.at({ page: 1 })),
    });

    expect(made.bars().map((bar) => bar.href)).toEqual([
      '/?page=1',
      undefined,
      undefined,
    ]);
  });

  it('close закрывает только соседние области', () => {
    const { made, calls } = shell();

    made.close('side');
    made.close('main');

    expect(calls).toEqual([['close', 'side']]);
  });
});

describe('ModuleShell — впереди та область, экран в которой открыли последним', () => {
  const list = json.encode(TaskListScreenDef.at({ page: 1 }));
  const card = json.encode(
    UserCardScreenDef.at({ userId: '00000000-0000-4000-8000-000000000001' }),
  );
  const loading = (address: AddressJson): PageViewState => ({
    ...EMPTY,
    status: 'loading',
    address,
  });
  const ready = (address: AddressJson): PageViewState => ({
    ...EMPTY,
    status: 'ready',
    address,
  });
  const front = (made: ModuleShell<object>) =>
    made.bars().find((bar) => bar.front)?.region;

  const beside = () => {
    const made = shell();
    made.change('main', loading(list));
    made.change('main', ready(list));
    made.change('side', loading(card));
    made.change('side', ready(card));
    return made;
  };

  it('пока открыта одна main — впереди она', () => {
    expect(front(shell().made)).toBe('main');
  });

  it('открыли экран в side — впереди side', () => {
    expect(front(beside().made)).toBe('side');
  });

  it('другой экран открыт в main при открытой side — впереди main', () => {
    const { made, change } = beside();

    change('main', loading(json.encode(TaskListScreenDef.at({ page: 2 }))));

    expect(front(made)).toBe('main');
  });

  it('тот же адрес main открыт снова — впереди main', () => {
    const { made, change } = beside();

    change('main', loading(list));

    expect(front(made)).toBe('main');
  });

  it('тот же адрес main открыт снова, пока ещё грузится, — впереди main', () => {
    const { made, change } = shell();
    change('main', loading(list));
    change('side', loading(card));

    change('main', loading(list));

    expect(front(made)).toBe('main');
  });

  it('обрыв связи посреди загрузки — не открытие: впереди та же', () => {
    const { made, change } = shell();
    change('main', loading(list));
    change('side', loading(card));

    change('main', { ...loading(list), stale: 'offline' });

    expect(front(made)).toBe('side');
  });

  it('живое перечитывание main при открытой side — впереди остаётся side', () => {
    const { made, change } = beside();

    change('main', { ...ready(list), refreshing: true });
    change('main', ready(list));

    expect(front(made)).toBe('side');
  });

  it('side закрыли — впереди main', () => {
    const { made, change } = beside();

    change('side', EMPTY);

    expect(front(made)).toBe('main');
  });

  it('перемена доходит до того, кто смотрит полосы', () => {
    const { made, change } = shell();
    const seen: (string | undefined)[] = [];
    made.watch((bars) => seen.push(bars.find((bar) => bar.front)?.region));
    seen.length = 0;

    change('side', loading(card));

    expect(seen).toEqual(['side']);
  });
});

describe('ModuleShell — соседняя область со словом вместо экрана', () => {
  const list = json.encode(TaskListScreenDef.at({ page: 0 }));
  const noted: PageViewState = { ...EMPTY, note: 'Такой страницы нет' };
  const side = (made: ModuleShell<object>) => {
    const bar = made.bars()[1];
    return [bar?.place.kind, bar?.open, bar?.front];
  };
  const withMain = () => {
    const made = shell();
    made.change('main', { ...EMPTY, status: 'loading', address: list });
    made.change('main', { ...EMPTY, status: 'ready', address: list });
    return made;
  };

  it('страницы нет — место открыто, закрывается и впереди', () => {
    const { made, change } = withMain();

    change('side', noted);

    expect(side(made)).toEqual(['absent', true, true]);
  });

  it('экран не открылся — впереди side, а не скрытая за main', () => {
    const { made, change } = withMain();

    change('side', { ...EMPTY, status: 'loading', address: list });
    change('side', { ...noted, failed: true });

    expect(side(made)).toEqual(['failed', true, true]);
  });

  it('повтор той же заметки не уводит вперёд с main', () => {
    const { made, change } = withMain();
    change('side', noted);
    change('main', { ...EMPTY, status: 'loading', address: list });

    change('side', { ...noted });

    expect(side(made)).toEqual(['absent', true, false]);
  });
});

describe('ModuleShell — соседний экран завершился с заметкой', () => {
  const list = json.encode(TaskListScreenDef.at({ page: 0 }));
  const done: PageViewState = { ...EMPTY, note: 'Готово' };
  const loading: PageViewState = {
    ...EMPTY,
    status: 'loading',
    address: list,
  };
  const side = (made: ModuleShell<object>) => {
    const bar = made.bars()[1];
    return [bar?.place.kind, bar?.open, bar?.front];
  };
  const shownSide = (status: 'ready' | 'refused' = 'ready') => {
    const made = shell();
    made.change('main', loading);
    made.change('main', { ...EMPTY, status: 'ready', address: list });
    made.change('side', loading);
    made.change('side', { ...EMPTY, status, address: list });
    return made;
  };

  it.each(['ready', 'refused'] as const)(
    'после показанного (%s) — закрыта, впереди main, и повтор заметки тоже',
    (status) => {
      const { made, change } = shownSide(status);

      change('side', done);
      expect(side(made)).toEqual(['closed', false, false]);
      change('side', { ...done });
      expect(side(made)).toEqual(['closed', false, false]);
    },
  );

  it('перечитывание показанного не вышло — «не открылось», а не закрыта', () => {
    const { made, change } = shownSide();

    change('side', {
      ...EMPTY,
      status: 'ready',
      address: list,
      refreshing: true,
    });
    change('side', { ...done, failed: true });

    expect(side(made)).toEqual(['failed', true, true]);
  });

  it('открыта снова и не открылась — «не открылось»', () => {
    const { made, change } = shownSide();
    change('side', done);

    change('side', loading);
    change('side', { ...done, failed: true });

    expect(side(made)).toEqual(['failed', true, true]);
  });

  it('выход во время перечитывания — не сбой: панель закрыта', () => {
    const { made, change } = shownSide();
    change('side', {
      ...EMPTY,
      status: 'ready',
      address: list,
      refreshing: true,
    });

    change('side', done);

    expect(side(made)).toEqual(['closed', false, false]);
  });

  it('после «Закрыть» неразборчивый адрес — «нет такой», а не пусто', () => {
    const { made, change } = shownSide();
    change('side', done);
    change('side', EMPTY);

    change('side', done);

    expect(side(made)).toEqual(['absent', true, true]);
  });
});

describe('ModuleShell — закрытый экран', () => {
  const refused = (code: string): PageViewState => ({
    status: 'refused',
    refreshing: false,
    issues: [],
    view: {
      status: 'refused',
      refusal: { code, text: 'Отказ домена', caught: false },
    } as PageViewState['view'],
  });
  const place = (made: ModuleShell<object>) => made.bars()[0]?.place;

  it('прерванное чтение перечитывается — прежнего экрана в месте не было', () => {
    const { made, change } = shell();
    change('main', { ...EMPTY, status: 'ready' });

    change('main', {
      ...refused(CoreErrors.SERVER_INTERNAL.code),
      stale: 'offline',
    });

    expect(made.bars()[0]).toMatchObject({
      first: true,
      place: { kind: 'loading' },
    });
  });

  it('гостю на UNAUTHORIZED — вход', () => {
    const { made, change } = shell();

    change('main', refused(CoreErrors.UNAUTHORIZED.code));

    expect(place(made)).toEqual({ kind: 'signIn' });
  });

  it('вошедшему — текст отказа', () => {
    const { made, change } = shell({ uuid: 'u-1', roles: [] });

    change('main', refused(CoreErrors.UNAUTHORIZED.code));

    expect(place(made)).toEqual({ kind: 'refused', text: 'Отказ домена' });
  });
});

describe('ModuleShell — полосы о связи и выпуске', () => {
  it('первый заход при обрыве: экрана нет — времени в полосе нет', () => {
    const { made, link, change } = shell();
    made.watch(() => {});

    link.set({ link: 'offline' });
    expect(made.notice()).toEqual({
      link: 'offline',
      outdated: false,
      leftActs: [],
      notes: [],
    });

    change('main', { ...EMPTY, note: 'Не вышло', failed: true });
    expect(made.notice().since).toBeUndefined();
  });

  it('связь клиента доходит до полосы', () => {
    const { made, link, change } = shell();
    made.watch(() => {});
    change('main', { status: 'ready', refreshing: false, issues: [] });
    const seen: unknown[] = [];
    made.watchNotice((notice) => seen.push(notice));

    link.set({ link: 'offline' });

    expect(seen).toEqual([
      { link: 'online', outdated: false, leftActs: [], notes: [] },
      {
        link: 'offline',
        outdated: false,
        since: '19:05',
        leftActs: [],
        notes: [],
      },
    ]);
  });

  it('«Данные на …» — в поясе из контекста клиента', () => {
    const { made, link, change } = shell();
    made.watch(() => {});
    change('main', { status: 'ready', refreshing: false, issues: [] });

    const { context } = link.source.get();
    link.set({ context: { ...context, timeZone: 'Asia/Almaty' } });
    link.set({ link: 'offline' });

    // 19:05 UTC.
    expect(made.notice().since).toBe('00:05');
  });

  it('«Данные на …»: время берётся раз за обрыв и сменяется при новом', () => {
    const { made, link, later, change } = shell();
    made.watch(() => {});
    change('main', { status: 'ready', refreshing: false, issues: [] });
    const since = () => made.notice().since;

    link.set({ link: 'offline' });
    later(3);
    link.set({ link: 'offline' });
    expect(since()).toBe('19:05');

    link.set({ link: 'online' });
    expect(since()).toBeUndefined();

    later(2);
    link.set({ link: 'offline' });
    expect(since()).toBe('19:10');
  });

  it('конец входа: signed-out модулям и полосе, что бы ни говорил клиент', () => {
    const { made, link } = shell({ uuid: 'u-1', roles: [] });
    link.set({ link: 'offline' });
    const apps: string[] = [];
    const notices: string[] = [];
    made.app.subscribe((app) => apps.push(app.link));
    made.watchNotice((notice) => notices.push(notice.link));

    made.signOut();
    link.set({ link: 'online' });

    expect(apps).toEqual(['offline', 'signed-out', 'signed-out']);
    expect(notices).toEqual(['offline', 'signed-out', 'signed-out']);
    expect(made.app.get().link).toBe('signed-out');
  });

  it('новый выпуск — в полосу, данное модулей не меняется', () => {
    const { made } = shell();
    const apps: unknown[] = [];
    const notices: boolean[] = [];
    made.app.subscribe((app) => apps.push(app));
    made.watchNotice((notice) => notices.push(notice.outdated));

    made.outdated();

    expect(notices).toEqual([false, true]);
    expect(apps).toHaveLength(1);
  });

  it('несделанное — в полосе, и после конца входа; смена списка — новая полоса', () => {
    const { made, left } = shell();
    const seen: (readonly PageLeftAct[])[] = [];
    const stop = made.watchNotice((notice) => seen.push(notice.leftActs));

    left.set([LEFT]);
    made.signOut();

    expect(seen).toEqual([[], [LEFT], [LEFT]]);
    expect(made.notice().leftActs).toEqual([LEFT]);

    stop();
    expect(left.listeners.size).toBe(0);
  });

  it('«Открыть» и «Скрыть» — клиенту; отказ открытия — сбой страницы', async () => {
    const { made, calls } = shell();
    await made.openLeft(LEFT);
    made.forgetLeft(LEFT);
    expect(calls).toEqual([
      ['openLeft', LEFT],
      ['forgetLeft', LEFT],
    ]);

    const failing = shell(undefined, {
      openLeft: async () => {
        throw new Error('нет кода');
      },
    });
    await failing.made.openLeft(LEFT);
    expect(failing.calls).toEqual([['fault']]);
  });
});

describe('ModuleShell — уведомления', () => {
  const ready: PageViewState = {
    status: 'ready',
    refreshing: false,
    issues: [],
  };

  it('слова берутся после первого показа main, не раньше, и один раз', () => {
    const { calls, change } = shell();
    change('side', ready);
    change('main', { ...ready, status: 'loading' });
    expect(calls).toEqual([]);

    change('main', ready);
    change('main', { ...ready });

    expect(calls).toEqual([['notes']]);
  });

  it('новая запись доходит до полосы', () => {
    const { made, notes } = shell();
    const seen: (readonly string[])[] = [];
    made.watchNotice((notice) =>
      seen.push(notice.notes.map(({ label }) => label)),
    );

    notes.set([NOTE]);

    expect(seen.at(-1)).toEqual(['Тебе назначена задача']);
    expect(made.notice().notes).toHaveLength(1);
  });

  it('openNote снимает запись и открывает экран', async () => {
    const { made, calls, notes } = shell();
    notes.set([NOTE]);
    const link = made.notice().notes[0]?.links[0];
    const address = link?.address ?? { screen: '', params: {} };

    await made.openNote('1', address);

    expect(calls).toEqual([
      ['notes'],
      ['forgetNote', NOTE],
      ['openLink', address],
    ]);
    expect(made.notice().notes).toEqual([]);
  });

  it('отказ открытия не бросает, а попадает в журнал', async () => {
    const { made, calls } = shell(undefined, {
      openLink: () => Promise.reject(new Error('нет кода')),
    });

    await made.openNote('1', { screen: 'x', params: {} });

    expect(calls).toEqual([['fault']]);
  });

  it('отписка от полосы снимает и подписку на записи', () => {
    const { made, notes } = shell();
    let told = 0;
    const stop = made.watchNotice(() => {
      told += 1;
    });

    stop();
    told = 0;
    notes.set([NOTE]);

    expect(told).toBe(0);
  });

  it('forgetNote убирает запись', () => {
    const { made, notes } = shell();
    notes.set([NOTE]);

    made.forgetNote('1');

    expect(made.notice().notes).toEqual([]);
  });
});

describe('ModuleShell — экран вне приложения (D-UI-284)', () => {
  /** Приложение, взявшее только список задач. */
  const tasksOnly = UiAppDef.define({
    name: 'tasksOnly',
    label: 'Только задачи',
    description: 'Приложение с одним экраном набора.',
    set: ExampleUiSetDef,
    channel: PAGE_CHANNEL,
    stories: [],
    entries: { start: entry(TaskListScreenDef.at({ page: 0 })) },
  });
  const USER = '00000000-0000-4000-8000-000000000001';
  const ready = (address: Address): PageViewState => ({
    ...EMPTY,
    status: 'ready',
    address: json.encode(address),
  });
  const user = ready(UserCardScreenDef.at({ userId: USER }));
  const card = ready(TaskCardScreenDef.at({ taskId: USER }));
  const list = ready(TaskListScreenDef.at({ page: 0 }));

  const narrow = () => {
    const rig = shell(
      undefined,
      {},
      {
        app: tasksOnly,
        entries: modules('todo'),
        routes: [route('tasks', '/', 'start')],
        placements: [],
      },
    );
    rig.made.watch(() => {});
    const bar = (region: string) =>
      rig.made.bars().find((each) => each.region === region);
    const faults = () =>
      rig.calls.filter((call) => (call as [string])[0] === 'fault');
    return { ...rig, bar, faults };
  };

  /** Что место области получило от каркаса. */
  const slot = () => {
    const seen: string[] = [];
    const made = {
      put: (given: ModuleEntry<object>) => seen.push(given.passport.name),
      clear: () => seen.push('clear'),
    } as unknown as ModuleSlot<object>;
    return { made, seen };
  };

  it.each([
    ['невзятого модуля в main', 'main', user, 'users'],
    ['невзятого модуля в modal', 'modal', user, 'users'],
    ['чужой взятого модуля в main', 'main', card, 'todo'],
    ['чужой взятого модуля в modal', 'modal', card, 'todo'],
  ])(
    'экран %s — «нет такой», fault и модуль не ставится',
    (_, region, state, module) => {
      const { made, change, bar, faults } = narrow();
      const place = slot();
      made.connect(region as 'main', place.made);
      place.seen.length = 0;

      change(region, state);

      expect(bar(region)?.place).toEqual({ kind: 'absent' });
      expect(bar(region)?.href).toBeUndefined();
      expect(place.seen).not.toContain(module);
      expect(faults()).toEqual([['fault', module]]);
    },
  );

  it('область modal с таким экраном открыта и закрывается', () => {
    const { made, change, bar, calls } = narrow();

    change('modal', user);
    made.close('modal');

    expect(bar('modal')).toMatchObject({ open: true, closable: true });
    expect(calls).toContainEqual(['close', 'modal']);
  });

  it.each(['loading', 'refused'] as const)(
    'чужой экран в состоянии %s — тоже «нет такой», без «Повторить»',
    (status) => {
      const { change, bar } = narrow();

      change('main', { ...user, status, failed: true });

      expect(bar('main')?.place).toEqual({ kind: 'absent' });
    },
  );

  it('код чужого экрана не открылся — всё равно «нет такой», а свой — «не открылось»', () => {
    const { change, bar } = narrow();
    /** Неудача открытия: адреса в состоянии клиента уже нет. */
    const broken: PageViewState = { ...EMPTY, note: 'Нет', failed: true };

    change('side', { ...user, status: 'loading' });
    change('side', broken);
    change('side', { ...broken });
    expect(bar('side')?.place).toEqual({ kind: 'absent' });

    change('side', { ...list, status: 'loading' });
    change('side', broken);
    expect(bar('side')?.place).toEqual({ kind: 'failed' });
  });

  it('fault — раз на показ, не на перерисовку', () => {
    const { made, change, faults } = narrow();

    change('main', { ...user, status: 'loading' });
    change('main', user);
    change('main', { ...user, refreshing: true });
    made.bars();
    made.bars();
    expect(faults()).toHaveLength(1);

    change('main', list);
    change('main', user);
    expect(faults()).toHaveLength(2);
  });

  it('тот же чужой экран открыт снова подряд — второй fault', () => {
    const { change, faults } = narrow();

    change('main', { ...card, status: 'loading' });
    change('main', card);
    change('main', { ...card, status: 'loading' });
    change('main', card);

    expect(faults()).toEqual([
      ['fault', 'todo'],
      ['fault', 'todo'],
    ]);
  });

  it.each([
    ['чужой экран', user, [['fault', 'users']]],
    ['свой экран', list, [['fault']]],
  ])(
    '«Открыть» уведомления не открылось, %s — одна строка в fault',
    async (_, state, lines) => {
      const failing: { open?: () => Promise<void> } = {};
      const rig = shell(
        undefined,
        { openLink: () => failing.open?.() ?? Promise.resolve() },
        {
          app: tasksOnly,
          entries: modules('todo'),
          routes: [route('tasks', '/', 'start')],
          placements: [],
        },
      );
      rig.made.watch(() => {});
      // Клиент начинает открытие и отказывает: кода экрана нет.
      failing.open = async () => {
        if (state === user) {
          rig.change('side', { ...state, status: 'loading' });
        }
        throw new Error('нет кода');
      };

      await rig.made.openNote('k', state.address as AddressJson);

      expect(
        rig.calls.filter((call) => (call as [string])[0] === 'fault'),
      ).toEqual(lines);
    },
  );

  it('модуль забыт в entries — те же слова и fault', () => {
    const { made, change, calls } = shell(
      undefined,
      {},
      { entries: modules('todo') },
    );
    made.watch(() => {});

    change('main', user);

    expect(made.bars()[0]?.place).toEqual({ kind: 'absent' });
    expect(calls.filter((call) => (call as [string])[0] === 'fault')).toEqual([
      ['fault', 'users'],
    ]);
  });

  it('свой экран — модуль ставится, fault нет', () => {
    const { made, change, bar, faults } = narrow();
    const place = slot();
    made.connect('main', place.made);

    change('main', list);

    expect(bar('main')?.place).toEqual({ kind: 'shown' });
    expect(bar('main')?.href).toBe('/');
    expect(place.seen).toContain('todo');
    expect(faults()).toEqual([]);
  });
});
