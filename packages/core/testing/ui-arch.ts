import type { AnyAppDef, AnyUseCaseDef } from 'dmg-core';
import { type ArchApp, reportArchCheck } from 'dmg-core/arch';
import type { GraphProvider } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { Address } from '../src/address/address';
import { UiGraphProvider } from '../src/graph/ui-graph-provider';
import {
  type AnyNotificationDef,
  NotificationDef,
  type NotificationSpec,
} from '../src/manifest/notification-def';
import {
  type AnyPlugDef,
  PlugDef,
  type PlugSpec,
  type PressVariantSpec,
  type VariantSpec,
} from '../src/manifest/plug-def';
import {
  type ActionSpec,
  type AnyScreenDef,
  ScreenDef,
  type ScreenExampleSpec,
  type ScreenSpec,
} from '../src/manifest/screen-def';
import type { ScreenExit } from '../src/manifest/screen-exit';
import {
  type AnySocketDef,
  SocketDef,
  type SocketSpec,
} from '../src/manifest/socket-def';
import {
  type AnyStoryDef,
  type OutcomeAfter,
  type OutcomeSpec,
  StoryDef,
  type StorySpec,
} from '../src/manifest/story-def';
import {
  type AnyUiAppDef,
  type EntrySpec,
  UiAppDef,
} from '../src/manifest/ui-app-def';
import {
  type AnyUiModuleDef,
  UiModuleDef,
} from '../src/manifest/ui-module-def';
import { type AnyUiSetDef, UiSetDef } from '../src/manifest/ui-set-def';

// Помощники тестов правил графа: сборка `ArchApp` сцены без домена — учебное
// приложение, поставщик `dmg-ui` и каталог сцены без файлов домена — и прогон
// `reportArchCheck` (в `testing/index.ts` не экспортируются).

/** Каталог сцены: `ArchApp.project` сцен, внутри — только вход графа. */
const SCENE_DIR = `${import.meta.dir}/scene`;

/** Отчёт `arch:check`: код выхода и строки; `rule` — строки одного правила. */
export class ArchReport {
  constructor(
    readonly code: number,
    readonly lines: readonly string[],
  ) {}

  static of(app: ArchApp): ArchReport {
    const lines: string[] = [];
    const code = reportArchCheck([app], (line) => {
      lines.push(line);
    });
    return new ArchReport(code, lines);
  }

  /** Строки вида `<ID>: …` для правила `id`. */
  rule(id: string): string[] {
    return this.lines.filter((line) => line.startsWith(`${id}: `));
  }
}

/** Части минимальной сцены: экраны, сторис, уведомления и их состав в приложении UI. */
export type SceneParts = {
  readonly screens: readonly AnyScreenDef[];
  /** Приложение домена; по умолчанию — учебное. */
  readonly app?: AnyAppDef;
  readonly stories?: readonly AnyStoryDef[];
  readonly notifications?: readonly AnyNotificationDef[];
  /** Места модуля сцены. */
  readonly sockets?: readonly AnySocketDef[];
  /** Вклады модуля сцены. */
  readonly plugs?: readonly AnyPlugDef[];
  /** Сторис приложения UI; по умолчанию — все сторис набора. */
  readonly appStories?: readonly AnyStoryDef[];
  /** Уведомления приложения UI; по умолчанию — все уведомления набора. */
  readonly appNotifications?: readonly AnyNotificationDef[];
  /** Входы приложения UI; по умолчанию — один, на первый экран. */
  readonly entries?: Readonly<Record<string, EntrySpec>>;
  /**
   * Второй модуль набора (`users`, после `todo`): экраны, сторис и вклады
   * потребителя в места модуля сцены. Его сторис входят в приложение UI по
   * умолчанию.
   */
  readonly consumer?: {
    readonly screens?: readonly AnyScreenDef[];
    readonly stories?: readonly AnyStoryDef[];
    readonly plugs?: readonly AnyPlugDef[];
  };
};

/**
 * Минимальный набор `miniUi` (модуль `todo`, по желанию — модуль-потребитель
 * `users`) и приложение UI `miniConsole`
 * поверх учебного домена. Конструкторы Def заполняют всё, что правилам не
 * важно, чтобы тест правила называл только то, что нарушает правило.
 */
export class UiScene {
  readonly set: AnyUiSetDef;
  /** Единственный модуль набора сцены (`todo`). */
  readonly module: AnyUiModuleDef;
  readonly app: AnyUiAppDef;

  constructor(parts: SceneParts) {
    const stories = parts.stories ?? [];
    const notifications = parts.notifications ?? [];
    this.module = UiModuleDef.define({
      name: 'todo',
      label: 'Задачи',
      description: 'Модуль сцены.',
      screens: parts.screens,
      stories,
      notifications,
      sockets: parts.sockets ?? [],
      plugs: parts.plugs ?? [],
    });
    const consumer = parts.consumer;
    const consumerStories = consumer?.stories ?? [];
    const modules =
      consumer === undefined
        ? [this.module]
        : [
            this.module,
            UiModuleDef.define({
              name: 'users',
              label: 'Пользователи',
              description: 'Модуль-потребитель сцены.',
              screens: consumer.screens ?? [],
              stories: consumerStories,
              plugs: consumer.plugs ?? [],
            }),
          ];
    this.set = UiSetDef.define({
      name: 'miniUi',
      label: 'Минимальный набор',
      description: 'Набор UI одной сцены теста.',
      app: parts.app ?? ExampleAppDef,
      modules,
    });
    const first = parts.screens[0];
    this.app = UiAppDef.define({
      name: 'miniConsole',
      label: 'Минимальное приложение',
      description: 'Приложение UI одной сцены теста.',
      set: this.set,
      channel: 'mini-channel',
      stories: parts.appStories ?? [...stories, ...consumerStories],
      notifications: parts.appNotifications ?? notifications,
      entries: parts.entries ?? (first ? { start: UiScene.entry(first) } : {}),
    });
  }

  /** Экран с заполненными текстами, чтением `listTasks` и пустыми данными. */
  static screen(name: string, over: Partial<ScreenSpec> = {}): ScreenDef {
    return new ScreenDef<ScreenSpec>({
      label: `Экран ${name}`,
      description: `Описание экрана ${name}.`,
      reads: [ListTasksUcDef],
      data: v.object({}),
      ...over,
      name,
    });
  }

  /** Сторис с первым экраном в старте, вызывающим `user` и пустыми исходами. */
  static story(
    name: string,
    screens: readonly AnyScreenDef[],
    over: Partial<StorySpec> = {},
  ): StoryDef {
    const start = screens[0];
    if (!start) throw new Error(`Сторис ${name}: нужен хотя бы один экран`);
    return StoryDef.define({
      label: `Сторис ${name}`,
      description: `Описание сторис ${name}.`,
      callers: ['user'],
      goal: 'чтобы проверить правило',
      start,
      screens,
      outcomes: {},
      ...over,
      name,
    });
  }

  /** Уведомление о назначении задачи с получателем из payload и чтением `listTasks`. */
  static notification(
    name: string,
    over: Partial<NotificationSpec> = {},
  ): AnyNotificationDef {
    return NotificationDef.define({
      ...UiScene.notificationSpec(name),
      ...over,
      name,
    });
  }

  /**
   * Спека уведомления `notification` без действий и заметок: основа для
   * `NotificationDef.define` теста, которому нужны типы своих ключей.
   */
  static notificationSpec(name: string) {
    return {
      name,
      label: `Уведомление ${name}`,
      description: `Описание уведомления ${name}.`,
      event: TaskEvents.assigned,
      recipients: { from: 'payload', fields: ['assigneeId'] },
      reads: [ListTasksUcDef],
      data: v.object({}),
    } satisfies NotificationSpec;
  }

  /** Место `part`: даёт владельца, без текстов, варианты свободные. */
  static socket(over: Partial<SocketSpec> = {}): AnySocketDef {
    return SocketDef.define({
      name: 'part',
      label: 'Раздел',
      description: 'Место сцены для вклада.',
      given: v.object({ owner: v.string() }),
      texts: {},
      variants: 'any',
      ...over,
    });
  }

  /**
   * Вклад `probe` в место `socket`: читает `listTasks`, данные — число
   * `open`; без текстов и вариантов.
   */
  static plug(socket: AnySocketDef, over: Partial<PlugSpec> = {}): AnyPlugDef {
    return PlugDef.define({
      name: 'probe',
      label: 'Проба',
      description: 'Вклад сцены.',
      socket,
      key: 'probe',
      reads: [ListTasksUcDef],
      data: v.object({ open: v.pipe(v.number(), v.description('Сколько')) }),
      texts: {},
      variants: {},
      ...over,
    });
  }

  /** Вариант-решение `completeTasks` с «что будет» `effect`. */
  static press(
    effect: string,
    over: Partial<PressVariantSpec> = {},
  ): VariantSpec {
    return {
      label: 'Выполнить',
      description: 'Выполняет задачи.',
      effect,
      uc: CompleteTasksUcDef,
      ...over,
    };
  }

  /** Вариант-переход на экраны `to`. */
  static go(...to: readonly AnyScreenDef[]): VariantSpec {
    return {
      label: 'Открыть',
      description: 'Переход вклада.',
      effect: 'откроет экран',
      to: () => to,
    };
  }

  /** Вариант-ссылка по пути `link` в данных вклада. */
  static link(link: string): VariantSpec {
    return {
      label: 'Сайт',
      description: 'Ссылка вклада.',
      effect: 'откроет сайт',
      link,
    };
  }

  /** Действие-переход на экраны `to`. */
  static jump(...to: readonly AnyScreenDef[]): ActionSpec {
    return {
      label: 'Перейти',
      description: 'Переход на другой экран.',
      to: () => to,
    };
  }

  /** Действие, вызывающее UC. */
  static call(uc: AnyUseCaseDef): ActionSpec {
    return { label: 'Вызвать', description: 'Вызов UC.', uc };
  }

  /** Выход экрана по имени; нет выхода — ошибка теста. */
  static exit(screen: AnyScreenDef, name: string): ScreenExit {
    const exit = screen.exits[name];
    if (!exit) throw new Error(`У экрана ${screen.name} нет выхода ${name}`);
    return exit;
  }

  /** Экран с выходом `done`: его исходы сторис называют цель выхода. */
  static exiting(name: string, over: Partial<ScreenSpec> = {}): ScreenDef {
    return UiScene.screen(name, {
      exits: { done: { label: 'Готово', description: 'Работа окончена.' } },
      ...over,
    });
  }

  /** Исход сторис по выходу `done` экрана; `after` — цель исхода, без неё — умолчание. */
  static outcome(screen: AnyScreenDef, after?: OutcomeAfter): OutcomeSpec {
    return {
      label: 'Работа окончена',
      description: 'Исход по выходу экрана.',
      exits: [UiScene.exit(screen, 'done')],
      ...(after === undefined ? {} : { after }),
    };
  }

  /** Пример экрана с данными, не зависящими от схем. */
  static example(
    params: unknown,
    data: unknown,
    state?: unknown,
  ): ScreenExampleSpec {
    return {
      label: 'Пример',
      description: 'Пример экрана.',
      params,
      data,
      ...(state === undefined ? {} : { state }),
    };
  }

  /** Вход приложения UI на экран с параметрами. */
  static entry(screen: AnyScreenDef, params: unknown = {}): EntrySpec {
    return {
      label: 'Вход',
      description: `Вход на экран ${screen.name}.`,
      address: new Address(screen, params),
    };
  }

  /**
   * Схема, которую тип не пускает в поле (`v.object` в `params`, не объект во
   * входе): правило ловит ровно то, что компилятор запретил бы.
   */
  static bypass<T>(schema: v.GenericSchema): T {
    return schema as unknown as T;
  }

  /**
   * Приложение для `arch:check` без домена: учебное приложение, поставщик
   * `dmg-ui` без каналов и чужие поставщики; проект — каталог сцены без
   * раннеров. Каталоги слоёв фронта — ключи без каталогов на диске: слою
   * нужен ключ (иначе ARC-13), файлов фронта у сцены нет.
   */
  static appOf(
    set: AnyUiSetDef,
    apps: readonly AnyUiAppDef[],
    providers: readonly GraphProvider[] = [],
  ): ArchApp {
    return {
      def: set.app,
      providers: [
        new UiGraphProvider({ set, apps, channels: [] }),
        ...providers,
      ],
      project: SCENE_DIR,
      runners: [],
      layers: {
        ui: [`${SCENE_DIR}/platform/ui`],
        'fe-app': [`${SCENE_DIR}/frontend/app`],
        'fe-logic': [`${SCENE_DIR}/frontend/{m}/logic`],
      },
      graphEntry: `${SCENE_DIR}/scene-entry.ts`,
    };
  }

  /** Приложение сцены; `providers` — чужие поставщики сверх `dmg-ui`. */
  arch(providers: readonly GraphProvider[] = []): ArchApp {
    return UiScene.appOf(this.set, [this.app], providers);
  }

  report(providers: readonly GraphProvider[] = []): ArchReport {
    return ArchReport.of(this.arch(providers));
  }
}

/** Модуль многомодульной сцены: экраны, сторис, уведомления, места и вклады; тексты модуля заполняет сцена. */
export type SceneModuleParts = {
  readonly screens: readonly AnyScreenDef[];
  readonly stories?: readonly AnyStoryDef[];
  readonly notifications?: readonly AnyNotificationDef[];
  readonly sockets?: readonly AnySocketDef[];
  readonly plugs?: readonly AnyPlugDef[];
};

/** Части многомодульной сцены: модули по именам и состав приложения UI. */
export type SetSceneParts = {
  /** Модули набора по именам, в порядке набора. */
  readonly modules: Readonly<Record<string, SceneModuleParts>>;
  /** Сторис приложения UI; по умолчанию — все сторис набора. */
  readonly appStories?: readonly AnyStoryDef[];
  /** Входы приложения UI; по умолчанию — один, на первый экран первого модуля. */
  readonly entries?: Readonly<Record<string, EntrySpec>>;
};

/**
 * Набор `miniUi` из нескольких модулей и приложение UI `miniConsole` поверх
 * учебного домена — для границы модулей (UI-35…UI-37, `UiSections`). Def
 * экранов и сторис — от `UiScene`; уведомления приложения — все уведомления набора.
 */
export class UiSetScene {
  readonly set: AnyUiSetDef;
  readonly app: AnyUiAppDef;

  constructor(parts: SetSceneParts) {
    const modules = Object.entries(parts.modules).map(([name, module]) =>
      UiModuleDef.define({
        name,
        label: `Модуль ${name}`,
        description: `Модуль ${name} сцены.`,
        screens: module.screens,
        stories: module.stories ?? [],
        notifications: module.notifications ?? [],
        sockets: module.sockets ?? [],
        plugs: module.plugs ?? [],
      }),
    );
    this.set = UiSetDef.define({
      name: 'miniUi',
      label: 'Минимальный набор',
      description: 'Набор UI из нескольких модулей одной сцены теста.',
      app: ExampleAppDef,
      modules,
    });
    const first = modules[0]?.screens[0];
    this.app = UiAppDef.define({
      name: 'miniConsole',
      label: 'Минимальное приложение',
      description: 'Приложение UI одной сцены теста.',
      set: this.set,
      channel: 'mini-channel',
      stories: parts.appStories ?? modules.flatMap((m) => m.stories),
      notifications: modules.flatMap((m) => m.notifications ?? []),
      entries: parts.entries ?? (first ? { start: UiScene.entry(first) } : {}),
    });
  }

  arch(): ArchApp {
    return UiScene.appOf(this.set, [this.app]);
  }

  report(): ArchReport {
    return ArchReport.of(this.arch());
  }
}
