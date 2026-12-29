import { describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { AddressCodec, type AddressJson } from 'dmg-ui';
import type { AppGiven, PageSession, PageViewState } from 'dmg-ui/web-ui';
import { TaskListScreenDef, UserCardScreenDef } from '../../../platform/ui';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import {
  closeToMain,
  faultLine,
  retryToHeading,
  WebAppShell,
  type WebAppShellSpec,
} from './web-app-shell';

const EMPTY: PageViewState = { status: 'empty', refreshing: false, issues: [] };
const json = new AddressCodec(ExampleWebAppUiAppDef.set);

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

const shell = (
  subject?: unknown,
  client: Partial<WebAppShellSpec['client']> = {},
) => {
  const link = session(subject);
  const theme = themes();
  const calls: unknown[] = [];
  const states = new Map<string, PageViewState>();
  const listeners = new Map<string, Set<(state: PageViewState) => void>>();
  let now = Date.UTC(2026, 11, 29, 19, 5);
  const made = new WebAppShell({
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
    entries: [],
    theme: theme.source,
    fault: () => calls.push(['fault']),
  });
  return {
    made,
    calls,
    link,
    theme,
    later: (minutes: number) => {
      now += minutes * 60_000;
    },
    change: (region: string, state: PageViewState) => {
      states.set(region, state);
      for (const listener of listeners.get(region) ?? []) listener(state);
    },
  };
};

describe('WebAppShell — каркас страницы', () => {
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

  it('отказ перехода не бросает, а попадает в журнал', async () => {
    const calls: string[] = [];
    const made = new WebAppShell({
      client: {
        route: () => Promise.reject(new Error('нет кода')),
        openLink: async () => {},
        retry: async () => {},
        close: () => {},
        session: () => session().source,
        source: () => ({ get: () => EMPTY, subscribe: () => () => {} }),
      },
      entries: [],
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

    change('side', { ...EMPTY, note: 'Экран недоступен', failed: true });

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

describe('WebAppShell — впереди та область, экран в которой открыли последним', () => {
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
  const front = (made: WebAppShell) =>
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

describe('WebAppShell — соседняя область со словом вместо экрана', () => {
  const list = json.encode(TaskListScreenDef.at({ page: 0 }));
  const noted: PageViewState = { ...EMPTY, note: 'Страница не найдена' };
  const side = (made: WebAppShell) => {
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

describe('WebAppShell — соседний экран завершился с заметкой', () => {
  const list = json.encode(TaskListScreenDef.at({ page: 0 }));
  const done: PageViewState = { ...EMPTY, note: 'Готово' };
  const loading: PageViewState = {
    ...EMPTY,
    status: 'loading',
    address: list,
  };
  const side = (made: WebAppShell) => {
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

describe('WebAppShell — закрытый экран', () => {
  const refused = (code: string): PageViewState => ({
    status: 'refused',
    refreshing: false,
    issues: [],
    view: {
      status: 'refused',
      refusal: { code, text: 'Отказ домена', caught: false },
    } as PageViewState['view'],
  });
  const place = (made: WebAppShell) => made.bars()[0]?.place;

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

describe('WebAppShell — кто смотрит меню', () => {
  it('гость — без uuid и ролей; права из контекста доходят', () => {
    expect(shell().made.viewer()).toEqual({ roles: [] });
    const { made, link } = shell({ uuid: 'u-1', roles: [] });
    const seen: unknown[] = [];
    made.watchViewer((viewer) => seen.push(viewer));

    link.set({
      context: {
        ...link.source.get().context,
        subject: { uuid: 'u-1', roles: ['admin'] },
      },
    });

    expect(seen).toEqual([
      { uuid: 'u-1', roles: [] },
      { uuid: 'u-1', roles: ['admin'] },
    ]);
  });
});

describe('WebAppShell — полосы о связи и выпуске', () => {
  it('первый заход при обрыве: экрана нет — времени в полосе нет', () => {
    const { made, link, change } = shell();
    made.watch(() => {});

    link.set({ link: 'offline' });
    expect(made.notice()).toEqual({ link: 'offline', outdated: false });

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
      { link: 'online', outdated: false },
      { link: 'offline', outdated: false, since: '19:05' },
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
});

describe('closeToMain — «Закрыть» у соседней области', () => {
  it('закрывает и после отрисовки ставит фокус на заголовок main', async () => {
    const calls: string[] = [];
    const heading = { focus: () => calls.push('focus h1') };
    const from = {
      closest: () => ({
        querySelectorAll: (selector: string) => {
          calls.push(selector);
          return [heading];
        },
      }),
    } as unknown as Element;

    await closeToMain(
      { close: (region) => calls.push(`close ${region}`) },
      'side',
      from,
      async () => calls.push('drawn'),
    );

    expect(calls).toEqual([
      'close side',
      'drawn',
      '[data-region="main"] h1',
      'focus h1',
    ]);
  });
});

describe('retryToHeading — «Повторить» на месте области', () => {
  /**
   * Страница после нажатия: заголовок рисуется на кадре `drawnAt`, фокус до
   * него — на `focused`.
   */
  const pressed = async (
    focused: 'body' | 'button' | 'nothing',
    drawnAt = 1,
    stayed = true,
  ) => {
    const calls: string[] = [];
    const body = {};
    const page = {
      body,
      activeElement: { body, button: {}, nothing: null }[focused],
    };
    let frames = 0;
    const heading = {
      focus: () => {
        calls.push('focus h1');
        page.activeElement = heading as never;
      },
    };
    const from = {
      closest: () => ({
        querySelectorAll: (selector: string) => {
          expect(selector).toBe('[data-region="side"] h1');
          return frames >= drawnAt ? [heading] : [];
        },
      }),
      ownerDocument: page,
    } as unknown as Element;
    await retryToHeading(
      {
        retry: async (region) => {
          calls.push(`retry ${region}`);
          return stayed;
        },
      },
      'side',
      from,
      async () => {
        frames += 1;
      },
    );
    return { calls, frames };
  };

  it('кнопка пропала вместе с фокусом — после чтения он на заголовке области', async () => {
    for (const focused of ['body', 'nothing'] as const) {
      expect((await pressed(focused)).calls).toEqual([
        'retry side',
        'focus h1',
      ]);
    }
  });

  it('раздел рисует заголовок не сразу — его ждут', async () => {
    expect((await pressed('body', 3)).calls).toEqual([
      'retry side',
      'focus h1',
    ]);
  });

  it('ушёл на другой экран, пока старое чтение ждало, — фокус не трогают', async () => {
    const { calls, frames } = await pressed('body', 1, false);
    expect(calls).toEqual(['retry side']);
    expect(frames).toBe(0);
  });

  it('фокус не пропал — его не трогают', async () => {
    expect((await pressed('button')).calls).toEqual(['retry side']);
  });

  it('заголовка так и нет — ждать перестают', async () => {
    const { calls, frames } = await pressed('body', Number.POSITIVE_INFINITY);
    expect(calls).toEqual(['retry side']);
    expect(frames).toBe(300);
  });
});

describe('faultLine — строка журнала страницы', () => {
  it('называет раздел, если он известен, и ничего больше', () => {
    expect(faultLine('todo')).toBe('Сбой раздела todo');
    expect(faultLine()).toBe('Сбой страницы');
    expect(faultLine('')).toBe('Сбой страницы');
  });
});
