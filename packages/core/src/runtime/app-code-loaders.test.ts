import { describe, expect, test } from 'bun:test';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  AccountSectionPlugCode,
  AccountSectionPlugDef,
  ExampleUiSetDef,
  exampleCodes,
  OWNER,
  ProfileSummaryScreenDef,
  profileCodes,
  TaskAssignedNotificationCode,
  TaskAssignedNotificationDef,
  TaskListScreenDef,
  TodoUiModuleDef,
  todoCodes,
  UserCardScreenCode,
  UserCardScreenDef,
  UsersUiModuleDef,
  usersCodes,
  ViewUserStoryDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import {
  ExampleMenuStubUiAppDef,
  ExampleStubUiAppDef,
} from '../../testing/ui-app.fixture';
import { UiScene } from '../../testing/ui-arch';
import {
  ConsumerUiModuleDef,
  PlugUiSetDef,
  plugSceneCodes,
  ServiceUiModuleDef,
  SummaryScreenCode,
  SummaryScreenDef,
  TasksPlugCode,
  TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { PlugDef } from '../manifest/plug-def';
import { ScreenDef } from '../manifest/screen-def';
import { UiAppDef } from '../manifest/ui-app-def';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import { ModuleRegistries } from './module-registries';

// Сборка кода области — приложения UI или набора целиком — из реестров
// модулей: у каждого модуля области ровно один реестр, иначе отказ UI-06 со
// всеми нарушениями. Код экрана и уведомления — из реестра модуля-хозяина.

/**
 * Набор сцены из двух модулей примера, `users` первым: полнота сборки набора
 * проверяется на нём — состав учебного набора растёт, а тексты отказа точные.
 */
const PairUiSetDef = UiSetDef.define({
  name: 'pairUi',
  label: 'Два модуля примера',
  description: 'Набор сцены: пользователи и задачи.',
  app: ExampleAppDef,
  modules: [UsersUiModuleDef, TodoUiModuleDef],
});

/** Модуль вне набора примера и его реестр кода. */
const StrayScreenDef = ScreenDef.define({
  name: 'stray',
  label: 'Вне набора',
  description: 'Экран модуля, которого нет в наборе.',
  reads: [],
  data: v.object({}),
});
const StrayUiModuleDef = UiModuleDef.define({
  name: 'stray',
  label: 'Вне набора',
  description: 'Модуль, которого нет в наборе примера.',
  screens: [StrayScreenDef],
  stories: [],
});
const strayCodes = () =>
  CodeLoaders.of(StrayUiModuleDef, [
    CodeLoader.screen(StrayScreenDef, async () => {
      throw new Error('не нужен');
    }),
  ]);

/** Приложение примера без сторис: один вход на карточку пользователя. */
const UserEntryUiAppDef = UiAppDef.define({
  name: 'exampleUserEntry',
  label: 'Только карточка пользователя',
  description: 'Приложение без сторис со входом на карточку пользователя.',
  set: ExampleUiSetDef,
  channel: 'dmg-ui-stub',
  stories: [],
  entries: {
    user: {
      label: 'Пользователь',
      description: 'Карточка своей учётной записи.',
      address: UserCardScreenDef.at({ userId: OWNER }),
    },
  },
});

/**
 * Приложение примера: сторис карточки пользователя (её связь — сторис
 * задач — отрезана) и уведомление модуля задач.
 */
const UserWithNoticeUiAppDef = UiAppDef.define({
  name: 'exampleUserNotice',
  label: 'Карточка пользователя и уведомление',
  description: 'Сторис модуля пользователей и уведомление модуля задач.',
  set: ExampleUiSetDef,
  channel: 'dmg-ui-stub',
  stories: [ViewUserStoryDef],
  notifications: [TaskAssignedNotificationDef],
  entries: {
    user: {
      label: 'Пользователь',
      description: 'Карточка своей учётной записи.',
      address: UserCardScreenDef.at({ userId: OWNER }),
    },
  },
});

/** Приложение примера: только вход на профиль — экран с местом раздела. */
const ProfileEntryUiAppDef = UiAppDef.define({
  name: 'exampleProfileEntry',
  label: 'Только профиль',
  description: 'Приложение без сторис со входом на профиль.',
  set: ExampleUiSetDef,
  channel: 'dmg-ui-stub',
  stories: [],
  entries: {
    profile: {
      label: 'Профиль',
      description: 'Сводка своей учётной записи.',
      address: ProfileSummaryScreenDef.at({}),
    },
  },
});

/** Текст броска вызова (синхронного или отказа промиса); не бросил — `undefined`. */
const failure = async (run: () => unknown): Promise<string | undefined> => {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
};

const names = (modules: readonly { readonly name: string }[]) =>
  modules.map((def) => def.name);

describe('AppCodeLoaders — полнота сборки приложения', () => {
  test('нет реестра модуля приложения — отказ UI-06 с именами приложения и модуля', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.of(ExampleMenuStubUiAppDef, [todoCodes()]),
      ),
    ).toBe(
      'UI-06: CodeLoaders приложения exampleMenuStub: нет реестра модуля users',
    );
  });

  test('реестр модуля вне приложения — отказ UI-06 «вне приложения»', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.of(ExampleStubUiAppDef, [todoCodes(), usersCodes()]),
      ),
    ).toBe(
      'UI-06: CodeLoaders приложения exampleStub: реестр модуля users вне приложения',
    );
  });

  test('два реестра одного модуля — отказ UI-06 «два реестра модуля»', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.of(ExampleStubUiAppDef, [todoCodes(), todoCodes()]),
      ),
    ).toBe(
      'UI-06: CodeLoaders приложения exampleStub: два реестра модуля todo',
    );
  });
});

describe('AppCodeLoaders — полнота сборки набора', () => {
  test('нет реестра модуля набора — отказ UI-06 с именами набора и модуля', async () => {
    expect(
      await failure(() => AppCodeLoaders.ofSet(PairUiSetDef, [todoCodes()])),
    ).toBe('UI-06: CodeLoaders набора pairUi: нет реестра модуля users');
  });

  test('реестры всех модулей набора — сборка без отказа; сборка кода учебного набора полна', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.ofSet(PairUiSetDef, [todoCodes(), usersCodes()]),
      ),
    ).toBeUndefined();
    expect(await failure(() => exampleCodes())).toBeUndefined();
  });

  test('реестр модуля другого набора — отказ UI-06 «вне набора»', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.ofSet(PairUiSetDef, [
          todoCodes(),
          usersCodes(),
          strayCodes(),
        ]),
      ),
    ).toBe('UI-06: CodeLoaders набора pairUi: реестр модуля stray вне набора');
  });

  test('нарушения сборки сразу — один отказ, строка UI-06 на каждое: нет, вне, два', async () => {
    expect(
      await failure(() =>
        AppCodeLoaders.ofSet(PairUiSetDef, [
          todoCodes(),
          strayCodes(),
          todoCodes(),
        ]),
      ),
    ).toBe(
      [
        'UI-06: CodeLoaders набора pairUi: нет реестра модуля users',
        'UI-06: CodeLoaders набора pairUi: реестр модуля stray вне набора',
        'UI-06: CodeLoaders набора pairUi: два реестра модуля todo',
      ].join('\n'),
    );
  });
});

describe('ModuleRegistries.required — модули области', () => {
  test('набор — все его модули в порядке набора', () => {
    expect(names(ModuleRegistries.required(PairUiSetDef))).toEqual([
      'users',
      'todo',
    ]);
  });

  test('приложение — хозяева его сторис и их экранов', () => {
    expect(names(ModuleRegistries.required(ExampleMenuStubUiAppDef))).toEqual([
      'todo',
      'users',
    ]);
  });

  test('модуль отрезанной сторис в приложение не входит', () => {
    expect(names(ModuleRegistries.required(ExampleStubUiAppDef))).toEqual([
      'todo',
    ]);
  });

  test('приложение без сторис со входом — модуль экрана входа', () => {
    expect(names(ModuleRegistries.required(UserEntryUiAppDef))).toEqual([
      'users',
    ]);
  });

  test('уведомление приложения — модуль-хозяин; порядок — модулей набора', () => {
    expect(names(ModuleRegistries.required(UserWithNoticeUiAppDef))).toEqual([
      'todo',
      'users',
    ]);
  });

  test('реестр кода — ещё модули вкладов мест экранов приложения; представления — нет', async () => {
    expect(names(ModuleRegistries.required(ProfileEntryUiAppDef))).toEqual([
      'profile',
    ]);
    expect(
      names(ModuleRegistries.required(ProfileEntryUiAppDef, true)),
    ).toEqual(['todo', 'users', 'profile']);
    expect(
      await failure(() =>
        AppCodeLoaders.of(ProfileEntryUiAppDef, [profileCodes()]),
      ),
    ).toBe(
      [
        'UI-06: CodeLoaders приложения exampleProfileEntry: нет реестра модуля todo',
        'UI-06: CodeLoaders приложения exampleProfileEntry: нет реестра модуля users',
      ].join('\n'),
    );
  });

  test('реестр кода — ещё модули вкладов мест уведомлений приложения', () => {
    const socket = UiScene.socket();
    const notice = UiScene.notification('caseOpened', {
      sockets: [{ socket, at: 'part' }],
    });
    const plug = PlugDef.define({
      name: 'tasksPart',
      label: 'Задачи',
      description: 'Вклад в место уведомления.',
      socket,
      key: 'tasks',
      reads: [],
      data: v.object({}),
      texts: {},
      variants: {},
    });
    const scene = new UiScene({
      screens: [],
      notifications: [notice],
      sockets: [socket],
      consumer: { plugs: [plug] },
      entries: {},
    });

    expect(names(ModuleRegistries.required(scene.app))).toEqual(['todo']);
    expect(names(ModuleRegistries.required(scene.app, true))).toEqual([
      'todo',
      'users',
    ]);
  });
});

describe('AppCodeLoaders — юнит экрана с местом', () => {
  test('связан со сборкой: действия — свои и варианты вкладов; кэш — на сборку', async () => {
    const codes = plugSceneCodes();
    const unit = await codes.screen(SummaryScreenDef);

    expect(Object.keys(unit.actions)).toEqual([
      'close',
      'tasks.completeAll',
      'tasks.create',
    ]);
    expect(await codes.screen(SummaryScreenDef)).toBe(unit);
    expect(await plugSceneCodes().screen(SummaryScreenDef)).not.toBe(unit);
  });

  test('экран без вкладов в наборе — юнит реестра модуля с действиями Def', async () => {
    const codes = exampleCodes();
    const unit = await codes.screen(TaskListScreenDef);

    expect(unit.actions).toBe(TaskListScreenDef.actions);
  });

  test('сбой загрузки кода вклада не кэшируется', async () => {
    let calls = 0;
    const codes = AppCodeLoaders.ofSet(PlugUiSetDef, [
      CodeLoaders.of(ServiceUiModuleDef, [
        CodeLoader.screen(
          SummaryScreenDef,
          async () => new SummaryScreenCode(),
        ),
      ]),
      CodeLoaders.of(ConsumerUiModuleDef, [
        CodeLoader.plug(TasksPlugDef, async () => {
          calls += 1;
          if (calls === 1) throw new Error('сбой загрузки');
          return new TasksPlugCode();
        }),
      ]),
    ]);

    await expect(codes.screen(SummaryScreenDef)).rejects.toThrow(
      'сбой загрузки',
    );
    expect((await codes.screen(SummaryScreenDef)).def).toBe(SummaryScreenDef);
    expect(calls).toBe(2);
  });
});

describe('AppCodeLoaders — область и код', () => {
  test('сборка приложения — его набор и приложение; сборка набора — без приложения', () => {
    const app = AppCodeLoaders.of(ExampleStubUiAppDef, [todoCodes()]);
    const set = exampleCodes();

    expect(app.set).toBe(ExampleUiSetDef);
    expect(app.app).toBe(ExampleStubUiAppDef);
    expect(set.set).toBe(ExampleUiSetDef);
    expect(set.app).toBeUndefined();
  });

  test('код экрана — из реестра модуля-хозяина', async () => {
    let loads = 0;
    const users = CodeLoaders.of(UsersUiModuleDef, [
      CodeLoader.screen(UserCardScreenDef, async () => {
        loads += 1;
        return new UserCardScreenCode();
      }),
      CodeLoader.plug(
        AccountSectionPlugDef,
        async () => new AccountSectionPlugCode(),
      ),
    ]);
    const codes = AppCodeLoaders.ofSet(PairUiSetDef, [todoCodes(), users]);

    const unit = await codes.screen(UserCardScreenDef);

    expect(unit.def).toBe(UserCardScreenDef);
    expect(loads).toBe(1);
  });

  test('код уведомления — из реестра модуля-хозяина', async () => {
    const note = new TaskAssignedNotificationCode();
    const codes = exampleCodes({ assignedNote: note });

    expect(await codes.notification(TaskAssignedNotificationDef)).toBe(note);
  });

  test('экран вне сборки — бросок с именами экрана и области', async () => {
    const codes = AppCodeLoaders.of(ExampleStubUiAppDef, [todoCodes()]);

    expect(await failure(() => codes.screen(UserCardScreenDef))).toMatch(
      /userCard.*exampleStub/,
    );
  });

  test('has: экран модуля сборки — есть, экран модуля вне сборки — нет', () => {
    const codes = AppCodeLoaders.of(ExampleStubUiAppDef, [todoCodes()]);

    expect(codes.has(TaskListScreenDef)).toBe(true);
    expect(codes.has(UserCardScreenDef)).toBe(false);
  });
});
