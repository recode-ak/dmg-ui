import { describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { AddressCodec, type AddressJson } from 'dmg-ui';
import type { PageViewState } from 'dmg-ui/web-ui';
import { TaskListScreenDef, UserCardScreenDef } from '../../../platform/ui';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { WebAppShell } from './web-app-shell';

const EMPTY: PageViewState = { status: 'empty', refreshing: false, issues: [] };
const json = new AddressCodec(ExampleWebAppUiAppDef.set);

const shell = (subject?: unknown) => {
  const calls: unknown[] = [];
  const states = new Map<string, PageViewState>();
  const listeners = new Map<string, (state: PageViewState) => void>();
  const made = new WebAppShell({
    client: {
      route: async (url: string) => {
        calls.push(['route', url]);
      },
      openLink: async (address: AddressJson) => {
        calls.push(['openLink', address]);
      },
      close: (region) => calls.push(['close', region]),
      source: (region) => ({
        get: () => states.get(region) ?? EMPTY,
        subscribe: (listener) => {
          listeners.set(region, listener);
          listener(states.get(region) ?? EMPTY);
          return () => listeners.delete(region);
        },
      }),
    },
    entries: [],
    app: {
      locale: 'ru',
      timeZone: 'UTC',
      theme: 'light',
      link: 'online',
      readOnly: false,
      own: { delegate: false, ...(subject === undefined ? {} : { subject }) },
    },
    fault: () => calls.push(['fault']),
  });
  return {
    made,
    calls,
    change: (region: string, state: PageViewState) => {
      states.set(region, state);
      listeners.get(region)?.(state);
    },
  };
};

describe('WebAppShell — каркас страницы', () => {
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
        close: () => {},
        source: () => ({ get: () => EMPTY, subscribe: () => () => {} }),
      },
      entries: [],
      app: {
        locale: 'ru',
        timeZone: 'UTC',
        theme: 'light',
        link: 'online',
        readOnly: false,
      },
      fault: () => calls.push('fault'),
    });

    await made.follow('/profile');

    expect(calls).toEqual(['fault']);
  });

  it('данное модуля — адрес области как URL страницы', () => {
    const { made } = shell();

    const given = made.given(
      'main',
      json.encode(TaskListScreenDef.at({ page: 1 })),
    );

    expect(given.at).toEqual({
      kind: 'page',
      region: 'main',
      href: '/?page=1',
    });
    expect(given.app.locale).toBe('ru');
  });

  it('полоса областей: открыта ли и что сказать, когда модуля нет', () => {
    const { made, change } = shell();
    let bars = made.bars();
    const stop = made.watch((next) => {
      bars = next;
    });
    expect(bars.map((bar) => [bar.region, bar.open, bar.closable])).toEqual([
      ['main', false, false],
      ['side', false, true],
      ['modal', false, true],
    ]);

    change('main', { ...EMPTY, note: 'Не найдено' });
    change('side', {
      ...EMPTY,
      status: 'ready',
      note: 'скажет сам модуль',
    });

    expect(bars[0]?.note).toBe('Не найдено');
    expect(bars[1]).toMatchObject({ open: true, note: undefined });
    stop();
  });

  it('close закрывает только соседние области', () => {
    const { made, calls } = shell();

    made.close('side');
    made.close('main');

    expect(calls).toEqual([['close', 'side']]);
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
  const note = (made: WebAppShell) => made.bars()[0]?.note;

  it('гостю на UNAUTHORIZED — «Войди, чтобы открыть»', () => {
    const { made, change } = shell();

    change('main', refused(CoreErrors.UNAUTHORIZED.code));

    expect(note(made)).toBe('Войди, чтобы открыть');
  });

  it('вошедшему — текст отказа', () => {
    const { made, change } = shell({ uuid: 'u-1' });

    change('main', refused(CoreErrors.UNAUTHORIZED.code));

    expect(note(made)).toBe('Отказ домена');
  });

  it('гостю на другой отказ — его текст', () => {
    const { made, change } = shell();

    change('main', refused(CoreErrors.ACCESS_DENIED.code));

    expect(note(made)).toBe('Отказ домена');
  });
});
