import { type DomainError, ok, type Result } from 'dmg-core';
import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { PlugDef } from '../src/manifest/plug-def';
import { PlugShow } from '../src/manifest/plug-show';
import { ScreenDef } from '../src/manifest/screen-def';
import type { DataOf } from '../src/manifest/screen-def.types';
import { SocketDef } from '../src/manifest/socket-def';
import { UiModuleDef } from '../src/manifest/ui-module-def';
import { UiSetDef } from '../src/manifest/ui-set-def';
import { AppCodeLoaders } from '../src/runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../src/runtime/code-loaders';
import {
  PlugCode,
  type PlugCommands,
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
