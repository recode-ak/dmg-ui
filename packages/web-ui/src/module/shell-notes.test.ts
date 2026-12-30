import { describe, expect, it } from 'bun:test';
import { AddressCodec, UiAppDef } from 'dmg-ui';
import {
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import type { PageInboxEntry, PageSession } from '../client/page-client.types';
import { PAGE_CHANNEL } from '../page-channel.const';
import { PageNotes } from '../view/page-notes';
import { PageNotePresenter } from '../view/page-views';
import { ShellNotes } from './shell-notes';

const APP = UiAppDef.define({
  name: 'shellNotes',
  label: 'Уведомления каркаса',
  description: 'Учебный набор для уведомлений каркаса.',
  set: ExampleUiSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  notifications: [TaskAssignedNotificationDef, TaskCompletedNotificationDef],
  entries: {
    start: {
      label: 'Вход',
      description: 'Вход тестового приложения.',
      address: TaskListScreenDef.at({ page: 0 }),
    },
  },
});

const WORDS = PageNotes.of(APP, [
  PageNotePresenter.for(TaskAssignedNotificationDef, ({ title }) => title),
  PageNotePresenter.for(TaskCompletedNotificationDef, ({ title }) => {
    if (title === 'бросок') throw new Error('представление');
    return title;
  }),
]);

const LINK = new AddressCodec(APP.set).encode(AssignedTasksScreenDef.at({}));
const OUTLINK = { name: 'details', label: 'Открыть задачу', link: 'https://x' };

const assigned = (title: string): PageInboxEntry => ({
  notification: 'exampleUi/todo/taskAssigned',
  data: { title },
  links: [LINK],
});
const completed = (title: string): PageInboxEntry => ({
  notification: 'exampleUi/todo/taskCompleted',
  data: { title },
  links: [LINK],
});

/** Уведомления каркаса поверх подставных входящих. */
const notes = (load: () => Promise<PageNotes> = async () => WORDS) => {
  let entries: readonly PageInboxEntry[] = [];
  const listeners = new Set<(next: readonly PageInboxEntry[]) => void>();
  const session: PageSession = {
    link: 'online',
    context: {
      locale: 'ru',
      timeZone: 'UTC',
      readOnly: false,
      delegate: false,
    },
  };
  const calls: string[] = [];
  let now = Date.UTC(2026, 11, 29, 19, 5);
  const set = (next: readonly PageInboxEntry[]) => {
    entries = next;
    for (const listener of listeners) listener(entries);
  };
  const made = new ShellNotes({
    app: APP,
    client: {
      inbox: () => ({
        get: () => entries,
        subscribe: (listener) => {
          listeners.add(listener);
          listener(entries);
          return () => listeners.delete(listener);
        },
      }),
      forgetNote: (entry) => set(entries.filter((each) => each !== entry)),
      session: () => ({ get: () => session, subscribe: () => () => {} }),
    },
    now: () => now,
    load: () => {
      calls.push('load');
      return load();
    },
    fault: () => calls.push('fault'),
  });
  return {
    made,
    calls,
    clear: () => set([]),
    arrive: (entry: PageInboxEntry) => set([...entries, entry]),
    later: () => {
      now += 60_000;
    },
  };
};

const flush = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

describe('ShellNotes', () => {
  it('подпись — сразу, слова — позже; ключ и время прежние', async () => {
    const words = Promise.withResolvers<PageNotes>();
    const { made, arrive, later } = notes(() => words.promise);
    let told = 0;
    made.watch(() => {
      told += 1;
    });

    arrive(assigned('Хлеб'));
    const before = made.list;
    later();
    words.resolve(WORDS);
    await flush();

    expect(before).toEqual([
      {
        key: '1',
        at: '19:05',
        label: 'Тебе назначена задача',
        links: [{ label: 'Назначенные мне', address: LINK }],
        outlinks: [],
      },
    ]);
    expect(made.list).toEqual([{ ...before[0]!, text: 'Хлеб' }]);
    expect(told).toBe(2);
  });

  it('слова уже есть — запись сразу с ними; старые впереди', async () => {
    const { made, arrive, later } = notes();
    arrive(assigned('Хлеб'));
    await flush();

    later();
    arrive(assigned('Сыр'));

    expect(made.list.map(({ key, at, text }) => [key, at, text])).toEqual([
      ['1', '19:05', 'Хлеб'],
      ['2', '19:06', 'Сыр'],
    ]);
  });

  it('код слов берётся один раз', async () => {
    const { made, calls, arrive } = notes();

    made.prepare();
    arrive(assigned('Хлеб'));
    arrive(assigned('Сыр'));
    made.prepare();
    await flush();

    expect(calls).toEqual(['load']);
  });

  it('слова не загрузились — подпись и один сбой в журнал', async () => {
    const { made, calls, arrive } = notes(() =>
      Promise.reject(new Error('кусок не загрузился')),
    );

    arrive(assigned('Хлеб'));
    await flush();
    arrive(assigned('Сыр'));
    await flush();

    expect(made.list.map(({ text }) => text)).toEqual([undefined, undefined]);
    expect(calls).toEqual(['load', 'fault']);
  });

  it('представление бросило — подпись и один сбой в журнал', async () => {
    const { made, calls, arrive } = notes();
    made.prepare();
    await flush();

    arrive(completed('бросок'));

    expect(made.list).toMatchObject([{ label: 'Поручение выполнено' }]);
    expect(made.list[0]?.text).toBeUndefined();
    expect(calls).toEqual(['load', 'fault']);
  });

  it('подпись ссылки — своя из уведомления, иначе экрана', () => {
    const { made, arrive } = notes();

    arrive(assigned('Хлеб'));
    arrive(completed('Хлеб'));

    expect(made.list.map(({ links }) => links[0]?.label)).toEqual([
      'Назначенные мне',
      '📋 Остальные мои задачи',
    ]);
  });

  it('нечитаемый адрес — без ссылки; кнопки-ссылки — как во входящих', () => {
    const { made, arrive } = notes();

    arrive({
      ...assigned('Хлеб'),
      links: [{ screen: 'нет/такого/экрана', params: {} }],
      outlinks: [OUTLINK],
    });

    expect(made.list).toMatchObject([{ links: [], outlinks: [OUTLINK] }]);
  });

  it('forget убирает запись по ключу; незнакомый ключ — ничего', () => {
    const { made, arrive } = notes();
    arrive(assigned('Хлеб'));
    arrive(assigned('Сыр'));

    made.forget('1');
    made.forget('9');

    expect(made.list.map(({ key }) => key)).toEqual(['2']);
  });

  it('слова приехали после очистки — снятую запись не возвращают', async () => {
    const words = Promise.withResolvers<PageNotes>();
    const { made, arrive, clear } = notes(() => words.promise);
    arrive(assigned('Хлеб'));

    clear();
    words.resolve(WORDS);
    await flush();

    expect(made.list).toEqual([]);
  });
});
