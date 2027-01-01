import { describe, expect, it } from 'bun:test';
import { AwaitingBus, MemoryLogger, useTempDir } from 'dmg-core/testing';
import { AssignTaskUcDef, ExampleApp } from 'dmg-core/testing/example';
import { AddressCodec, AppCodeLoaders, UiAppDef } from 'dmg-ui';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { oplogRecords, T0 } from 'dmg-ui/testing/fixtures';
import {
  type ModuleEntry,
  type ModuleSlot,
  ModuleViews,
  PAGE_CHANNEL,
  PageHost,
  PageNotes,
  PageRouteDef,
  PageWire,
} from 'dmg-ui/web-ui';
import { ManualPageClock, MemoryPageHistory } from 'dmg-ui/web-ui/testing';
import { todoCodes } from '../../../frontend/todo/logic';
import { screenShow } from '../../../frontend/web-app-kit/screen-views';
import {
  ExampleUiSetDef,
  TaskCardScreenDef,
  TaskListScreenDef,
  TodoUiModuleDef,
  UserCardScreenDef,
} from '../../../platform/ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { PLACES } from '../../web/server/runner-web.const';
import { StepPlace } from '../../web/view/step-place';
import { LinkPress } from './link-press';
import { moduleEntries } from './module-entries';
import { openPage, type PageEnv } from './page-start';

// Сайт берёт из набора один экран одного модуля (D-UI-284) и проходит весь
// путь страницы: ни одно место не должно спрашивать про остальной набор.

const app = UiAppDef.define({
  name: 'tasksPages',
  label: 'Только задачи',
  description: 'Приложение страниц с частью модулей набора.',
  set: ExampleUiSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Мои задачи',
      description: 'Список своих задач с начала.',
      address: TaskListScreenDef.at({ page: 0 }),
    },
  },
});

const routes = [
  PageRouteDef.define({
    name: 'tasks',
    label: 'Мои задачи',
    description: 'Главная страница.',
    visible: true,
    path: '/',
    entry: 'start',
  }),
] as const;

const USER = '00000000-0000-4000-8000-000000000001';

const tmp = useTempDir('partial-app-');

const open = async () => {
  const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
  const anna = EXAMPLE_PEOPLE[0]?.uuid ?? '';
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [anna] },
    { ...context, clock: () => T0 },
  );
  const server = new UiServer({
    app,
    set: app.set,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const host = new PageHost({
    app,
    server,
    tokens: async () => anna,
    callers: example.callers,
    places: PLACES,
    logger: context.logger,
    subjectToWire: exampleSubjectWire.toWire,
  });
  const wire = new PageWire(host);
  const connected = await wire.connect('t');
  if (!connected.ok) throw new Error('нет соединения');

  const log: string[] = [];
  const env: PageEnv = {
    browser: {
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: () => 0,
      document: {
        title: '',
        visibilityState: 'visible',
        documentElement: { style: {} },
        querySelector: () => null,
        querySelectorAll: () => [],
      },
      matchMedia: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    } as unknown as Window,
    root: {} as HTMLElement,
    origin: 'http://example.test',
    clock: new ManualPageClock(),
    connect: () => {
      throw new Error('соединение уже есть');
    },
    reload: () => {},
    log: (text) => log.push(text),
  };
  const page = openPage(env, {
    link: new LinkPress({ now: () => true, clock: new ManualPageClock() }),
    app,
    codes: AppCodeLoaders.of(app, [todoCodes({})]),
    routes,
    placements: [],
    end: connected.value,
    history: new MemoryPageHistory(),
    stepPlace: StepPlace.key,
    reviveSubject: exampleSubjectWire.revive,
    notes: async () => PageNotes.of(app, []),
    entries: (client, passports, fault) =>
      moduleEntries({
        set: app.set,
        client,
        passports,
        drafts: {
          store: {
            get: () => undefined,
            set: () => {},
            remove: () => {},
            keys: () => [],
          },
          owner: () => 'local',
        } as never,
        fault,
        modules: [
          [
            TodoUiModuleDef,
            async () => {
              const views = ModuleViews.of(
                TodoUiModuleDef,
                [screenShow(TaskListScreenDef, () => ({}))],
                app,
              );
              if (views.find('exampleUi/todo/taskList') === undefined) {
                throw new Error('нет вида своего экрана');
              }
              return { contract: 1, show: () => ({}) } as never;
            },
          ],
        ],
      }),
  });
  /** Что каркас ставит в `main`. */
  const put: ModuleEntry<HTMLElement>[] = [];
  let shown = false;
  page.shell.connect('main', {
    put: (entry: ModuleEntry<HTMLElement>) => {
      put.push(entry);
      shown = true;
    },
    clear: () => {
      shown = false;
    },
  } as unknown as ModuleSlot<HTMLElement>);
  const settled = async () => {
    await wire.settled();
    await new Promise((resolve) => setTimeout(resolve));
    await wire.settled();
  };
  await page.boot();
  await settled();
  /** Полосы по именам областей. */
  const bar = (region: 'main' | 'side') =>
    page.shell.bars().find((each) => each.region === region);
  const ran = (op: string) =>
    oplogRecords(tmp().path).filter((record) => record.op === op).length;
  return { ...page, log, put, shown: () => shown, settled, bar, ran };
};

describe('приложение страниц с частью модулей набора', () => {
  it('паспорт и меню — только своего модуля; свой экран открыт и рисуется', async () => {
    const page = await open();

    expect(page.passports.map((passport) => passport.name)).toEqual(['todo']);
    expect(page.bar('main')?.place.kind).toBe('shown');
    expect(page.shown()).toBe(true);
    await page.put[0]?.load(0);
    expect(page.log).toEqual([]);
  });

  it('операцию, которую зовёт только чужой экран, сервер не исполняет', async () => {
    const page = await open();

    const outcome = await page.client.call(AssignTaskUcDef, {
      taskId: USER,
      assigneeId: USER,
    });

    expect(outcome.kind).toBe('refused');
    expect(page.ran('assignTask')).toBe(0);
    expect(page.ran('listTasks')).toBeGreaterThan(0);
  });

  it('адрес чужого экрана — вход `start` с заметкой «Страница не найдена»', async () => {
    const page = await open();

    await page.shell.follow(`/users/userCard?userId=${USER}`);
    await page.settled();

    expect(page.client.source('main').get()).toMatchObject({
      note: 'Страница не найдена',
      address: { screen: 'exampleUi/todo/taskList' },
    });
  });

  it.each([
    [
      'чужой экран своего модуля',
      TaskCardScreenDef.at({ taskId: USER }),
      'todo',
    ],
    ['экран невзятого модуля', UserCardScreenDef.at({ userId: USER }), 'users'],
  ])(
    'ссылка уведомления на %s — место absent, одна строка журнала',
    async (_, address, module) => {
      // Без размещения такая ссылка открывает экран в `side`.
      const page = await open();

      await page.shell.openNote('k', new AddressCodec(app.set).encode(address));
      await page.settled();

      expect(page.bar('side')).toMatchObject({
        place: { kind: 'absent' },
        open: true,
        closable: true,
      });
      expect(page.bar('main')?.place.kind).toBe('shown');
      expect(page.log).toEqual([`Сбой раздела ${module}`]);
    },
  );
});
