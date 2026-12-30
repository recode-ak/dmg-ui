import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  F,
  type OutputOf,
  ok,
  type Result,
  type SerializedResult,
} from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  ExampleAppDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type FieldChoices,
  type FieldValues,
  fieldLong,
  fieldSkip,
  type LocalFns,
  type ParamsOf,
  ScreenCode,
  ScreenDef,
  type StateOf,
  type UcCall,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
  type CaughtTexts,
  ChatViews,
  DIALOG_CHANNEL,
  ScreenPresenter,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';
import {
  CreateInput,
  DAYS,
  EDIT_INITIAL,
  EDIT_VERSION,
  EditInput,
  JumpToInput,
  MEMBERS,
  PRIORITIES,
  TeamInput,
  WeekInput,
} from './wizard-form.fixture';

// Экраны мастера чата над формами `wizard-form.fixture` (D-UI-136): «Заявка»
// (создание, правка с секретом и версией, форма из одного поля, переход на
// доску), «Доска» (возврат к заявке — тому же адресу или другому) и
// «Дополнительно» (форма с умолчанием, длинный текст, локальное действие с
// полем, подпись пропуска необязательного поля), «Запись» (действия с UC: правка с версией и отказом на поле,
// создание, подтверждение, «Обновить» — действие без полей с исходом
// `stayed`; данные записи — в `RecordWorld`) и «Выбор»
// (множественный выбор нажатием: набор из семи и из двадцати пяти вариантов
// с пределами, длинная подпись, форма из одного набора). Только Def,
// код экранов, набор и представления: беседу и исполнитель собирает тест —
// фикстура `src/` не импортирует. Код экранов пишет вызовы действий в
// `WizardCalls`.

/** Заявка, чей секрет задан на сервере. */
export const REQUEST_ID = 'req-1';

/** Заявка без заданного секрета: другой адрес того же экрана. */
export const OTHER_ID = 'req-2';

/** Умолчание поля «Темп» формы «Быстро»: пустой ввод не нужен. */
export const QUICK_PACE = 3;

/** Вход «Быстро»: одно числовое поле с умолчанием в коде экрана. */
export const QuickInput = v.object({
  pace: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(10),
    v.title('Темп'),
  ),
});

/** Вход «Написать»: тема и необязательный длинный текст без предела длины. */
export const ComposeInput = v.object({
  subject: v.pipe(v.string(), v.nonEmpty(), v.title('Тема')),
  body: v.optional(v.pipe(v.string(), v.title('Текст'), fieldLong())),
});

/** Подпись пропуска поля «Слово» (D-UI-164). */
export const SKIP_WORD = 'Без слова';

/** Вход «Отказать»: единственное необязательное поле с подписью пропуска. */
export const DeclineInput = v.object({
  word: v.optional(v.pipe(v.string(), v.title('Слово'), fieldSkip(SKIP_WORD))),
});

/** Вход «Ответить»: тема и необязательное слово с подписью пропуска. */
export const AnswerInput = v.object({
  subject: v.pipe(v.string(), v.nonEmpty(), v.title('Тема')),
  word: v.optional(v.pipe(v.string(), v.title('Слово'), fieldSkip(SKIP_WORD))),
});

/** Вход локального действия «Заметка»: одно поле. */
export const NoteInput = v.object({
  memo: v.pipe(v.string(), v.title('Заметка')),
});

/** Заявка: три формы с полями и переход на доску. */
export const TaskRequestScreenDef = ScreenDef.define({
  name: 'taskRequest',
  label: 'Заявка',
  description: 'Заявка: создание, правка, переход к части и доска.',
  params: v.strictObject({
    id: v.pipe(v.string(), v.description('Номер заявки')),
  }),
  reads: [],
  data: v.object({
    secretSet: v.pipe(v.boolean(), v.description('Код доступа задан')),
  }),
  actions: {
    create: {
      label: 'Создать',
      description: 'Создание заявки: пять полей.',
      input: CreateInput,
    },
    edit: {
      label: 'Править',
      description: 'Правка заявки: те же поля и код доступа.',
      input: EditInput,
    },
    jumpTo: {
      label: 'К части',
      description: 'Переход к части: одно поле.',
      input: JumpToInput,
    },
    toBoard: {
      label: 'На доску',
      description: 'Уход на доску заявок.',
      to: (): readonly AnyScreenDef[] => [TaskBoardScreenDef],
    },
  },
});

/** Доска: возврат к заявке `req-1` или к другой заявке. */
export const TaskBoardScreenDef = ScreenDef.define({
  name: 'taskBoard',
  label: 'Доска',
  description: 'Доска заявок: вход в заявку.',
  reads: [],
  data: v.object({}),
  actions: {
    openRequest: {
      label: 'Открыть заявку',
      description: 'Заявка req-1.',
      to: (): readonly AnyScreenDef[] => [TaskRequestScreenDef],
    },
    openOther: {
      label: 'Открыть другую',
      description: 'Заявка req-2.',
      to: (): readonly AnyScreenDef[] => [TaskRequestScreenDef],
    },
  },
});

/** Дополнительно: форма с умолчанием, длинный текст и локальное действие. */
export const TaskExtraScreenDef = ScreenDef.define({
  name: 'taskExtra',
  label: 'Дополнительно',
  description: 'Формы с умолчанием, длинным текстом и локальное действие.',
  reads: [],
  data: v.object({}),
  state: v.strictObject({
    memo: v.pipe(v.string(), v.description('Заметка')),
  }),
  actions: {
    quick: {
      label: 'Быстро',
      description: 'Одно поле с умолчанием в коде экрана.',
      input: QuickInput,
    },
    compose: {
      label: 'Написать',
      description: 'Тема и длинный текст без предела длины.',
      input: ComposeInput,
    },
    decline: {
      label: 'Отказать',
      description: 'Единственное необязательное поле с подписью пропуска.',
      input: DeclineInput,
    },
    answer: {
      label: 'Ответить',
      description: 'Тема и необязательное поле с подписью пропуска.',
      input: AnswerInput,
    },
  },
  locals: {
    note: {
      label: 'Заметка',
      description:
        'Локальное действие с одним полем: пишет заметку в состояние.',
      input: NoteInput,
    },
  },
});

/** Выбор: действия с набором — единственное поле и набор рядом с названием. */
export const TaskPickScreenDef = ScreenDef.define({
  name: 'taskPick',
  label: 'Выбор',
  description: 'Множественный выбор нажатием: неделя и команда.',
  reads: [],
  data: v.object({}),
  actions: {
    week: {
      label: 'Неделя',
      description: 'Единственное поле: набор дней, от 1 до 3.',
      input: WeekInput,
    },
    team: {
      label: 'Команда',
      description: 'Название и набор участников, от 2 до 3.',
      input: TeamInput,
    },
  },
});

/** Задача, на которую указывают вызовы UC экрана «Запись». */
export const RECORD_TASK = testUuid(7);

/** Вход «Напомнить»: булево, дата и обязательный секрет — подтверждение при вводе секрета. */
export const NoticeInput = v.object({
  urgent: v.pipe(v.boolean(), v.title('Срочно')),
  remindOn: v.pipe(
    v.string(),
    v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
    v.title('Когда'),
  ),
  pin: v.pipe(F.secret(v.string()), v.title('Пин')),
});

/**
 * Запись: действия с UC `completeTask` (в тесте он «сервер»): правка с версией и
 * секретом, создание, напоминание с подтверждением и переход на доску. Отказ
 * `ALREADY_DONE` ложится на поле `dueOn` (D-UI-135), прочие — на форму.
 */
export const TaskRecordScreenDef = ScreenDef.define({
  name: 'taskRecord',
  label: 'Запись',
  description: 'Запись: правка с версией, создание, напоминание, доска.',
  reads: [],
  data: v.object({
    version: v.pipe(v.number(), v.description('Версия записи')),
    title: v.pipe(v.string(), v.description('Название')),
    priority: v.pipe(v.string(), v.description('Приоритет')),
    days: v.pipe(v.array(v.string()), v.description('Дни')),
    dueOn: v.pipe(v.string(), v.description('Срок')),
    comment: v.pipe(v.string(), v.description('Комментарий')),
    secretSet: v.pipe(v.boolean(), v.description('Код доступа задан')),
  }),
  actions: {
    save: {
      label: 'Сохранить',
      description: 'Правка записи: поля, код доступа и версия.',
      input: EditInput,
      uc: CompleteTaskUcDef,
    },
    file: {
      label: 'Подать',
      description: 'Создание записи: пять полей.',
      input: CreateInput,
      uc: CompleteTaskUcDef,
    },
    remind: {
      label: 'Напомнить',
      description: 'Напоминание с подтверждением и секретом.',
      input: NoticeInput,
      uc: CompleteTaskUcDef,
      confirm: {
        label: 'Отправить напоминание?',
        description: 'Адресат получит его сразу.',
      },
    },
    refresh: {
      label: 'Обновить',
      description: 'Действие без полей: остаётся на экране, ревизия растёт.',
    },
    toBoard: {
      label: 'На доску',
      description: 'Уход на доску заявок.',
      to: (): readonly AnyScreenDef[] => [TaskBoardScreenDef],
    },
  },
  catches: [{ error: TaskErrors.ALREADY_DONE, field: 'dueOn' }],
});

/** Данные записи: то, что экран читает при загрузке. */
export type RecordData = {
  version: number;
  title: string;
  priority: string;
  days: string[];
  dueOn: string;
  comment: string;
  secretSet: boolean;
};

/**
 * «Сервер» экрана «Запись»: тест меняет запись между показом и отправкой.
 * `loads` — сколько раз экран читал запись; `failure` — чтение отказывает, `throws` — бросает.
 */
export type RecordWorld = {
  record: RecordData;
  loads: number;
  failure?: DomainError;
  throws?: Error;
};

/** Запись версии `EDIT_VERSION` с начальными значениями правки; секрет задан. */
export const recordWorld = (): RecordWorld => ({
  loads: 0,
  record: {
    version: EDIT_VERSION,
    title: EDIT_INITIAL.title,
    priority: EDIT_INITIAL.priority,
    days: [...EDIT_INITIAL.days],
    dueOn: EDIT_INITIAL.dueOn,
    comment: EDIT_INITIAL.comment,
    secretSet: true,
  },
});

/**
 * Ответ UC `completeTask` как «сервера» записи: версия во входе не совпала с
 * версией записи — `VERSION_CONFLICT`, иначе успех; без версии сверки нет.
 */
export const recordAnswer =
  (world: RecordWorld) =>
  (call: UcCall): SerializedResult<OutputOf<typeof CompleteTaskUcDef>> => {
    const sent = (call.input as { readonly expectedVersion?: number })
      .expectedVersion;
    if (sent === undefined || sent === world.record.version) return ok({});
    return err(
      ErrorDef.serialize(
        CoreErrors.VERSION_CONFLICT.make({
          aggregate: 'Task',
          uuid: RECORD_TASK,
        }),
      ),
    );
  };

/** Вызовы действий: имя, адрес заявки, вход и версия правки, какими они дошли до кода экрана. */
export type WizardCalls = {
  readonly sent: {
    readonly action: string;
    readonly id: string | undefined;
    readonly input: unknown;
    readonly expectedVersion: number | undefined;
  }[];
};

/** Пустой журнал вызовов. */
export const wizardCalls = (): WizardCalls => ({ sent: [] });

type Request = typeof TaskRequestScreenDef;
type Extra = typeof TaskExtraScreenDef;

class TaskRequestCode extends ScreenCode<Request> {
  override readonly actions: Partial<ActionSteps<Request>> = {
    create: {
      done: ({ input, params, expectedVersion }) =>
        this.take('create', params, input, expectedVersion),
    },
    edit: {
      done: ({ input, params, expectedVersion }) =>
        this.take('edit', params, input, expectedVersion),
    },
    jumpTo: {
      done: ({ input, params, expectedVersion }) =>
        this.take('jumpTo', params, input, expectedVersion),
    },
    toBoard: { done: () => TaskBoardScreenDef.at({}) },
  };

  constructor(private readonly calls: WizardCalls) {
    super();
  }

  override async load({
    params,
  }: {
    readonly params: ParamsOf<Request>;
  }): Promise<Result<DataOf<Request>, DomainError>> {
    return ok({ secretSet: params.id !== OTHER_ID });
  }

  override choices(name: string): FieldChoices {
    return name === 'create' || name === 'edit'
      ? { priority: PRIORITIES, days: DAYS }
      : {};
  }

  /** Правка: начальные значения; код доступа задан на сервере, кроме заявки `req-2`. */
  override defaults(name: string, data: DataOf<Request>): FieldValues {
    if (name !== 'edit') return {};
    return data.secretSet
      ? { ...EDIT_INITIAL, accessCode: 'server-secret' }
      : { ...EDIT_INITIAL };
  }

  override editing(name: string) {
    return name === 'edit' ? { version: EDIT_VERSION } : undefined;
  }

  private take(
    action: string,
    params: ParamsOf<Request>,
    input: unknown,
    expectedVersion: number | undefined,
  ) {
    this.calls.sent.push({ action, id: params.id, input, expectedVersion });
    return TaskRequestScreenDef.at(params);
  }
}

type Record_ = typeof TaskRecordScreenDef;

class TaskRecordCode extends ScreenCode<Record_> {
  override readonly actions: Partial<ActionSteps<Record_>> = {
    save: {
      command: ({ expectedVersion }) => ({
        taskId: RECORD_TASK,
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      }),
      done: ({ input, expectedVersion }) =>
        this.take('save', input, expectedVersion),
    },
    file: {
      command: () => ({ taskId: RECORD_TASK }),
      done: ({ input, expectedVersion }) =>
        this.take('file', input, expectedVersion),
    },
    remind: {
      command: () => ({ taskId: RECORD_TASK }),
      done: ({ input, expectedVersion }) =>
        this.take('remind', input, expectedVersion),
    },
    refresh: { done: () => TaskRecordScreenDef.at({}) },
    toBoard: { done: () => TaskBoardScreenDef.at({}) },
  };

  constructor(
    private readonly calls: WizardCalls,
    private readonly world: RecordWorld,
  ) {
    super();
  }

  override async load(): Promise<Result<DataOf<Record_>, DomainError>> {
    const { record, failure, throws } = this.world;
    this.world.loads += 1;
    if (throws !== undefined) throw throws;
    if (failure !== undefined) return err(failure);
    return ok({ ...record, days: [...record.days] });
  }

  override choices(name: string): FieldChoices {
    return name === 'save' || name === 'file'
      ? { priority: PRIORITIES, days: DAYS }
      : {};
  }

  /** Правка: значения записи; код доступа задан на сервере, пока `secretSet`. */
  override defaults(name: string, data: DataOf<Record_>): FieldValues {
    if (name !== 'save') return {};
    const { title, priority, days, dueOn, comment, secretSet } = data;
    return {
      title,
      priority,
      days,
      dueOn,
      comment,
      ...(secretSet ? { accessCode: 'server-secret' } : {}),
    };
  }

  /** Правка начинается с версии записи, которую показал экран. */
  override editing(name: string, data: DataOf<Record_>) {
    return name === 'save' ? { version: data.version } : undefined;
  }

  private take(
    action: string,
    input: unknown,
    expectedVersion: number | undefined,
  ) {
    this.calls.sent.push({ action, id: undefined, input, expectedVersion });
    return TaskRecordScreenDef.at({});
  }
}

class TaskBoardCode extends ScreenCode<typeof TaskBoardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof TaskBoardScreenDef>> = {
    openRequest: { done: () => TaskRequestScreenDef.at({ id: REQUEST_ID }) },
    openOther: { done: () => TaskRequestScreenDef.at({ id: OTHER_ID }) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class TaskExtraCode extends ScreenCode<Extra> {
  override readonly actions: Partial<ActionSteps<Extra>> = {
    quick: {
      done: ({ input, expectedVersion }) =>
        this.take('quick', input, expectedVersion),
    },
    compose: {
      done: ({ input, expectedVersion }) =>
        this.take('compose', input, expectedVersion),
    },
    decline: {
      done: ({ input, expectedVersion }) =>
        this.take('decline', input, expectedVersion),
    },
    answer: {
      done: ({ input, expectedVersion }) =>
        this.take('answer', input, expectedVersion),
    },
  };

  override readonly locals: Partial<LocalFns<Extra>> = {
    note: (state, _data, input): StateOf<Extra> => ({
      ...state,
      memo: input.memo,
    }),
  };

  constructor(private readonly calls: WizardCalls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override initialState(): StateOf<Extra> {
    return { memo: '' };
  }

  /** «Быстро»: умолчание в коде экрана — «След.» доступна без ввода. */
  override defaults(name: string): FieldValues {
    return name === 'quick' ? { pace: QUICK_PACE } : {};
  }

  private take(
    action: string,
    input: unknown,
    expectedVersion: number | undefined,
  ) {
    this.calls.sent.push({ action, id: undefined, input, expectedVersion });
    return TaskExtraScreenDef.at({});
  }
}

type Pick_ = typeof TaskPickScreenDef;

class TaskPickCode extends ScreenCode<Pick_> {
  override readonly actions: Partial<ActionSteps<Pick_>> = {
    week: { done: ({ input }) => this.take('week', input) },
    team: { done: ({ input }) => this.take('team', input) },
  };

  constructor(private readonly calls: WizardCalls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override choices(name: string): FieldChoices {
    if (name === 'week') return { days: DAYS };
    return name === 'team' ? { members: MEMBERS } : {};
  }

  private take(action: string, input: unknown) {
    this.calls.sent.push({
      action,
      id: undefined,
      input,
      expectedVersion: undefined,
    });
    return TaskPickScreenDef.at({});
  }
}

export const WizardUiModuleDef = UiModuleDef.define({
  name: 'wizard',
  label: 'Мастер',
  description: 'Заявка, доска и дополнительные формы мастера чата.',
  screens: [
    TaskRequestScreenDef,
    TaskBoardScreenDef,
    TaskExtraScreenDef,
    TaskRecordScreenDef,
    TaskPickScreenDef,
  ],
  stories: [],
});

export const WizardSetDef = UiSetDef.define({
  name: 'wizardUi',
  label: 'Набор мастера',
  description: 'Локальные экраны мастера чата.',
  app: ExampleAppDef,
  modules: [WizardUiModuleDef],
});

/** Приложение диалога: вход `start` — заявка `req-1`, `board` — доска, `extra` — дополнительно, `record` — запись, `pick` — выбор. */
export const WizardAppDef = UiAppDef.define({
  name: 'wizardDialog',
  label: 'Мастер',
  description: 'Приложение UI локальных экранов мастера чата.',
  set: WizardSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Заявка',
      description: 'Заявка req-1.',
      address: TaskRequestScreenDef.at({ id: REQUEST_ID }),
    },
    board: {
      label: 'Доска',
      description: 'Доска заявок.',
      address: TaskBoardScreenDef.at({}),
    },
    extra: {
      label: 'Дополнительно',
      description: 'Формы с умолчанием и длинным текстом.',
      address: TaskExtraScreenDef.at({}),
    },
    record: {
      label: 'Запись',
      description: 'Запись с UC: правка, создание, напоминание.',
      address: TaskRecordScreenDef.at({}),
    },
    pick: {
      label: 'Выбор',
      description: 'Множественный выбор нажатием.',
      address: TaskPickScreenDef.at({}),
    },
  },
});

/** Свои тексты отказов экрана «Запись» по коду из `catches` — для тестов, где они нужны. */
export const RECORD_CAUGHT: CaughtTexts = {
  [TaskErrors.ALREADY_DONE.code]: 'Срок уже прошёл.',
};

/** Текст вида «Записи»: подпись экрана; тесту перечитывания нужны данные. */
type RecordText = (view: { readonly data?: RecordData }) => string;

const wizardChatViews = (
  caught: CaughtTexts,
  record: RecordText = () => 'Запись',
) =>
  ChatViews.of(WizardUiModuleDef, [
    ScreenPresenter.for(TaskRequestScreenDef, () => 'Заявка'),
    ScreenPresenter.for(TaskBoardScreenDef, () => 'Доска'),
    ScreenPresenter.for(TaskExtraScreenDef, () => 'Дополнительно'),
    ScreenPresenter.for(TaskRecordScreenDef, record, caught),
    ScreenPresenter.for(TaskPickScreenDef, () => 'Выбор'),
  ]);

/**
 * Представления экранов набора (для `Conversation`): текст вида — подпись
 * экрана; `caught` — свои тексты отказов «Записи» (по умолчанию нет).
 */
export const wizardViews = (caught: CaughtTexts = {}, record?: RecordText) =>
  AppChatViews.ofSet(WizardSetDef, [wizardChatViews(caught, record)]);

/** Те же представления для приложения диалога — узел бесед (`Conversations`) сверяет приложение. */
export const wizardAppViews = () =>
  AppChatViews.of(WizardAppDef, [wizardChatViews({})]);

const wizardCodeLoaders = (calls: WizardCalls, world: RecordWorld) =>
  CodeLoaders.of(WizardUiModuleDef, [
    CodeLoader.screen(
      TaskRequestScreenDef,
      async () => new TaskRequestCode(calls),
    ),
    CodeLoader.screen(TaskBoardScreenDef, async () => new TaskBoardCode()),
    CodeLoader.screen(TaskExtraScreenDef, async () => new TaskExtraCode(calls)),
    CodeLoader.screen(
      TaskRecordScreenDef,
      async () => new TaskRecordCode(calls, world),
    ),
    CodeLoader.screen(TaskPickScreenDef, async () => new TaskPickCode(calls)),
  ]);

/** Код экранов набора; вызовы действий — в `calls`, данные «Записи» — в `world`. */
export const wizardLoaders = (
  calls: WizardCalls,
  world: RecordWorld = recordWorld(),
) => AppCodeLoaders.ofSet(WizardSetDef, [wizardCodeLoaders(calls, world)]);

/** Тот же код для приложения диалога — узел бесед (`Conversations`) сверяет приложение. */
export const wizardAppLoaders = (
  calls: WizardCalls,
  world: RecordWorld = recordWorld(),
) => AppCodeLoaders.of(WizardAppDef, [wizardCodeLoaders(calls, world)]);
