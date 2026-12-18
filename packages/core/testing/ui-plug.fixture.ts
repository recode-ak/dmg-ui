import { type DomainError, ok, type Result } from 'dmg-core';
import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { NotificationDef } from '../src/manifest/notification-def';
import { PlugDef } from '../src/manifest/plug-def';
import { PlugShow } from '../src/manifest/plug-show';
import { ScreenDef } from '../src/manifest/screen-def';
import type { AnyScreenDef, DataOf } from '../src/manifest/screen-def.types';
import { SocketDef } from '../src/manifest/socket-def';
import { UiModuleDef } from '../src/manifest/ui-module-def';
import { UiSetDef } from '../src/manifest/ui-set-def';
import { AppCodeLoaders } from '../src/runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../src/runtime/code-loaders';
import { NotificationCode } from '../src/runtime/notification-code';
import { Availability } from '../src/screen/availability';
import {
  type PlugAvailabilityFns,
  type PlugChoicesFns,
  PlugCode,
  type PlugCommands,
  type PlugDefaultsFns,
  type PlugGoes,
  type PlugLoadContext,
  type PlugLoaded,
} from '../src/screen/plug-code';
import {
  type ActionSteps,
  type LoadContext,
  ScreenCode,
} from '../src/screen/screen-code';

// Сцена места и вклада для тестов ядра (из входа `testing` не
// экспортируется): сервис со сводкой и местом «раздел», потребитель с
// вкладом «задачи» на учебных UC.

/** Владелец, которого сервис даёт вкладу. */
export const SECTION_OWNER = 'u-1';

/** Место «раздел»: даёт владельца, берёт число дел; заголовок обязателен, строки — списком. */
export const SectionSocketDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: v.object({ owner: v.string() }),
  take: v.object({ count: v.number() }),
  texts: {
    title: { label: 'Заголовок', description: 'Строка.', required: true },
    lines: { label: 'Строки', description: 'Сведения.', many: true },
  },
  variants: 'any',
});

/** Место, которого нет на экранах сцены. */
export const OtherSocketDef = SocketDef.define({
  name: 'other',
  label: 'Другое',
  description: 'Место вне экранов сцены.',
  given: v.object({}),
  texts: {},
  variants: 'any',
});

/**
 * Сводка сервиса: разделы вкладов списком показов; свой ответ на «задачи
 * нет» — у экрана, не у вариантов вклада.
 */
export const SummaryScreenDef = ScreenDef.define({
  name: 'summary',
  label: 'Сводка',
  description: 'Сводка с разделами других модулей.',
  reads: [],
  data: v.object({ sections: v.array(PlugShow.schema(SectionSocketDef)) }),
  actions: { close: { label: 'Закрыть', description: 'Закрыть сводку.' } },
  exits: { closed: { label: 'Закрыта', description: 'Сводка закрыта.' } },
  catches: [TaskErrors.NOT_FOUND],
  sockets: [{ socket: SectionSocketDef, at: 'sections' }],
  examples: {
    empty: {
      label: 'Без разделов',
      description: 'Ни один вклад не показан.',
      params: {},
      data: { sections: [] },
    },
  },
});

/** Вклад «задачи»: решение для всех открытых и новая задача (вход — из UC). */
export const TasksPlugDef = PlugDef.define({
  name: 'tasks',
  label: 'Задачи',
  description: 'Открытые задачи владельца в его сводке.',
  socket: SectionSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  data: v.object({ open: v.number(), ids: v.array(v.string()) }),
  texts: { title: 'Мои задачи', lines: ['Открытых: {open}'] },
  variants: {
    completeAll: {
      label: 'Выполнить все',
      description: 'Выполняет открытые задачи.',
      effect: 'Выполнит задач: {open}',
      uc: CompleteTasksUcDef,
      confirm: { label: 'Выполнить все?', description: 'Вернуть нельзя.' },
      done: 'Выполнено задач: {open}',
      catches: [{ error: TaskErrors.ALREADY_DONE, note: 'Уже выполнены' }],
    },
    create: {
      label: 'Новая задача',
      description: 'Создаёт задачу.',
      effect: 'Создаст задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
    },
  },
  examples: {
    two: {
      label: 'Две открытые',
      description: 'У владельца две открытые задачи.',
      given: { owner: SECTION_OWNER },
      data: { open: 2, ids: ['t-1', 't-2'] },
      take: { count: 2 },
    },
  },
});

type Summary = typeof SummaryScreenDef;
type Tasks = typeof TasksPlugDef;

/** Код сводки: показ каждого вклада места по ключам набора. */
export class SummaryScreenCode extends ScreenCode<Summary> {
  override readonly actions: Partial<ActionSteps<Summary>> = {
    close: { done: () => SummaryScreenDef.exits.closed.with() },
  };

  override async load({
    plugs,
  }: LoadContext<Summary>): Promise<Result<DataOf<Summary>, DomainError>> {
    const shows = await Promise.all(
      plugs
        .keys(SectionSocketDef)
        .map((key) =>
          plugs.show(SectionSocketDef, key, { owner: SECTION_OWNER }),
        ),
    );
    return ok({ sections: shows.filter((show) => show !== undefined) });
  }
}

/** Код вклада: открытые задачи владельца; нет открытых — дела нет. */
export class TasksPlugCode extends PlugCode<Tasks> {
  override readonly commands: Partial<PlugCommands<Tasks>> = {
    completeAll: ({ data }) => ({ taskIds: data.ids }),
  };

  override async load({
    read,
  }: PlugLoadContext<Tasks>): Promise<PlugLoaded<Tasks> | undefined> {
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok) return undefined;
    const ids = listed.value
      .filter((task) => task.status === 'open')
      .map((task) => task.uuid);
    if (ids.length === 0) return undefined;
    return { data: { open: ids.length, ids }, take: { count: ids.length } };
  }
}

export const ServiceUiModuleDef = UiModuleDef.define({
  name: 'service',
  label: 'Сервис',
  description: 'Сводка с местом раздела.',
  screens: [SummaryScreenDef],
  stories: [],
  sockets: [SectionSocketDef],
});

export const ConsumerUiModuleDef = UiModuleDef.define({
  name: 'consumer',
  label: 'Потребитель',
  description: 'Вклад задач в сводку.',
  screens: [],
  stories: [],
  plugs: [TasksPlugDef],
});

export const PlugUiSetDef = UiSetDef.define({
  name: 'plugUi',
  label: 'Сцена вклада',
  description: 'Сервис и потребитель.',
  app: ExampleAppDef,
  modules: [ServiceUiModuleDef, ConsumerUiModuleDef],
});

/** Подмена кода сцены: сводки и вклада. */
export type PlugSceneCodes = {
  readonly summary?: ScreenCode<Summary, never>;
  readonly tasks?: PlugCode<Tasks, never>;
};

/** Сборка кода набора сцены; `over` подменяет код сводки или вклада. */
export const plugSceneCodes = (over: PlugSceneCodes = {}): AppCodeLoaders =>
  AppCodeLoaders.ofSet(PlugUiSetDef, [
    CodeLoaders.of(ServiceUiModuleDef, [
      CodeLoader.screen(
        SummaryScreenDef,
        async () => over.summary ?? new SummaryScreenCode(),
      ),
    ]),
    CodeLoaders.of(ConsumerUiModuleDef, [
      CodeLoader.plug(
        TasksPlugDef,
        async () => over.tasks ?? new TasksPlugCode(),
      ),
    ]),
  ]);

/** Экран потребителя — цель варианта-перехода вклада «переходы». */
export const DetailScreenDef = ScreenDef.define({
  name: 'detail',
  label: 'Подробно',
  description: 'Экран потребителя.',
  params: v.strictObject({ id: v.string() }),
  reads: [],
  data: v.object({ id: v.string() }),
});

/**
 * Вклад «переходы»: переход на экран потребителя, ссылка по адресу из данных
 * вклада и решение с вводом (варианты, начальные значения и доступность —
 * из кода вклада).
 */
export const MovesPlugDef = PlugDef.define({
  name: 'moves',
  label: 'Переходы',
  description: 'Переход, ссылка и решение с вводом.',
  socket: SectionSocketDef,
  key: 'moves',
  reads: [],
  data: v.object({
    id: v.string(),
    invite: v.optional(v.string()),
    locked: v.boolean(),
  }),
  texts: { title: 'Переходы {id}' },
  variants: {
    open: {
      label: 'Открыть',
      description: 'Открывает экран потребителя.',
      effect: 'откроет {id}',
      to: (): readonly AnyScreenDef[] => [DetailScreenDef],
    },
    site: {
      label: 'Сайт',
      description: 'Ссылка наружу.',
      effect: 'откроет сайт',
      link: 'invite',
    },
    rename: {
      label: 'Новая',
      description: 'Создаёт задачу с названием.',
      effect: 'создаст задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
      done: 'Создана из {id}',
    },
  },
  examples: {
    open: {
      label: 'Открытый',
      description: 'Переход, ссылка и решение доступны.',
      given: { owner: SECTION_OWNER },
      data: { id: 'm-1', invite: 'zq-group/m-1', locked: false },
      take: { count: 1 },
    },
  },
});

type Moves = typeof MovesPlugDef;

/** Данные вклада «переходы» по умолчанию. */
export const MOVES_DATA = {
  id: 'm-1',
  invite: 'zq-group/m-1',
  locked: false,
} as const;

/**
 * Код вклада «переходы»: данные — `data` (без них — дела нет), переход — на
 * экран потребителя по `id`, «Новая» отключена у закрытого, начальное
 * название — `id`, вариант названия — один.
 */
export class MovesPlugCode extends PlugCode<Moves> {
  override readonly go: Partial<PlugGoes<Moves>> = {
    open: ({ data }) => DetailScreenDef.at({ id: data.id }),
  };

  override readonly availability: Partial<PlugAvailabilityFns<Moves>> = {
    rename: ({ data }) => Availability.when(!data.locked, 'Закрыто'),
  };

  override readonly choices: Partial<PlugChoicesFns<Moves>> = {
    rename: ({ data }) => ({
      title: [{ value: data.id, label: `Как ${data.id}` }],
    }),
  };

  override readonly defaults: Partial<PlugDefaultsFns<Moves>> = {
    rename: ({ data }) => ({ title: data.id }),
  };

  constructor(
    private readonly data: PlugLoaded<Moves>['data'] | undefined = MOVES_DATA,
  ) {
    super();
  }

  override async load(): Promise<PlugLoaded<Moves> | undefined> {
    return this.data === undefined
      ? undefined
      : { data: this.data, take: { count: 1 } };
  }
}

/** Код экрана потребителя: данные — параметр адреса. */
export class DetailScreenCode extends ScreenCode<typeof DetailScreenDef> {
  override async load({
    params,
  }: LoadContext<typeof DetailScreenDef>): Promise<
    Result<DataOf<typeof DetailScreenDef>, DomainError>
  > {
    return ok({ id: params.id });
  }
}

export const MovesUiModuleDef = UiModuleDef.define({
  name: 'movesConsumer',
  label: 'Потребитель переходов',
  description: 'Экран потребителя и вклад с переходом.',
  screens: [DetailScreenDef],
  stories: [],
  plugs: [MovesPlugDef],
});

export const MovesUiSetDef = UiSetDef.define({
  name: 'movesUi',
  label: 'Сцена переходов',
  description: 'Сервис и потребитель с переходом.',
  app: ExampleAppDef,
  modules: [ServiceUiModuleDef, MovesUiModuleDef],
});

/** Сборка кода сцены переходов; `moves` подменяет код вклада. */
export const movesSceneCodes = (
  moves: PlugCode<Moves, never> = new MovesPlugCode(),
): AppCodeLoaders =>
  AppCodeLoaders.ofSet(MovesUiSetDef, [
    CodeLoaders.of(ServiceUiModuleDef, [
      CodeLoader.screen(SummaryScreenDef, async () => new SummaryScreenCode()),
    ]),
    CodeLoaders.of(MovesUiModuleDef, [
      CodeLoader.screen(DetailScreenDef, async () => new DetailScreenCode()),
      CodeLoader.plug(MovesPlugDef, async () => moves),
    ]),
  ]);

/**
 * Уведомление сервиса с местом «раздел» на пути `case` (D-UI-205): текст —
 * свой, дело — показ вклада; ссылка наружу — по адресу из данных.
 */
export const SummaryNoteNotificationDef = NotificationDef.define({
  name: 'summaryNote',
  label: 'Сводка изменилась',
  description: 'Уведомление сервиса с разделом вклада.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  reads: [],
  data: v.object({
    text: v.string(),
    site: v.optional(v.string()),
    case: v.optional(PlugShow.schema(SectionSocketDef)),
  }),
  sockets: [{ socket: SectionSocketDef, at: 'case' }],
  actions: {
    visit: {
      label: 'Сайт',
      description: 'Ссылка наружу.',
      link: 'site',
    },
    // Путь внутрь показа вклада: адрес есть только в итоговых данных превью.
    own: {
      label: 'Свой раздел',
      description: 'Ссылка по ключу показа вклада.',
      link: 'case.key',
    },
  },
  examples: {
    plain: {
      label: 'Без дела',
      description: 'Текст сервиса без показа вклада.',
      data: { text: 'Новое дело', site: 'zq-group/s-1' },
    },
  },
});

/** Код уведомления сводки: данные пусты — превью `load` не зовёт. */
export class SummaryNoteCode extends NotificationCode<
  typeof SummaryNoteNotificationDef
> {
  override async load() {
    return ok({ text: 'Новое дело' });
  }
}

export const NoteServiceUiModuleDef = UiModuleDef.define({
  name: 'noteService',
  label: 'Сервис уведомления',
  description: 'Уведомление с местом раздела.',
  screens: [],
  stories: [],
  notifications: [SummaryNoteNotificationDef],
  sockets: [SectionSocketDef],
});

export const NoteUiSetDef = UiSetDef.define({
  name: 'noteUi',
  label: 'Сцена уведомления с местом',
  description: 'Сервис с уведомлением и потребитель с вкладом.',
  app: ExampleAppDef,
  modules: [NoteServiceUiModuleDef, ConsumerUiModuleDef],
});

/** Сборка кода сцены уведомления; `tasks` подменяет код вклада. */
export const noteSceneCodes = (
  tasks: PlugCode<Tasks, never> = new TasksPlugCode(),
): AppCodeLoaders =>
  AppCodeLoaders.ofSet(NoteUiSetDef, [
    CodeLoaders.of(NoteServiceUiModuleDef, [
      CodeLoader.notification(
        SummaryNoteNotificationDef,
        async () => new SummaryNoteCode(),
      ),
    ]),
    CodeLoaders.of(ConsumerUiModuleDef, [
      CodeLoader.plug(TasksPlugDef, async () => tasks),
    ]),
  ]);
