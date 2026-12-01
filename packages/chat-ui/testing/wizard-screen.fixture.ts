import { type DomainError, ok, type Result } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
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
  type LocalFns,
  type ParamsOf,
  ScreenCode,
  ScreenDef,
  type StateOf,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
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
  PRIORITIES,
} from './wizard-form.fixture';

// Экраны мастера чата над формами `wizard-form.fixture` (D-UI-135): «Заявка»
// (создание, правка с секретом и версией, форма из одного поля, переход на
// доску), «Доска» (возврат к заявке — тому же адресу или другому) и
// «Дополнительно» (форма с умолчанием, длинный текст, локальное действие с
// полем). Только Def, код экранов, набор и представления: беседу и
// исполнитель собирает тест — фикстура `src/` не импортирует. Код экранов
// пишет вызовы действий в `WizardCalls`.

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

export const WizardUiModuleDef = UiModuleDef.define({
  name: 'wizard',
  label: 'Мастер',
  description: 'Заявка, доска и дополнительные формы мастера чата.',
  screens: [TaskRequestScreenDef, TaskBoardScreenDef, TaskExtraScreenDef],
  stories: [],
});

export const WizardSetDef = UiSetDef.define({
  name: 'wizardUi',
  label: 'Набор мастера',
  description: 'Локальные экраны мастера чата.',
  app: ExampleAppDef,
  modules: [WizardUiModuleDef],
});

/** Приложение диалога: вход `start` — заявка `req-1`, `board` — доска, `extra` — дополнительно. */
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
  },
});

/** Представления экранов: текст вида — подпись экрана. */
export const wizardViews = () =>
  AppChatViews.ofSet(WizardSetDef, [
    ChatViews.of(WizardUiModuleDef, [
      ScreenPresenter.for(TaskRequestScreenDef, () => 'Заявка'),
      ScreenPresenter.for(TaskBoardScreenDef, () => 'Доска'),
      ScreenPresenter.for(TaskExtraScreenDef, () => 'Дополнительно'),
    ]),
  ]);

/** Код экранов набора; вызовы действий — в `calls`. */
export const wizardLoaders = (calls: WizardCalls) =>
  AppCodeLoaders.ofSet(WizardSetDef, [
    CodeLoaders.of(WizardUiModuleDef, [
      CodeLoader.screen(
        TaskRequestScreenDef,
        async () => new TaskRequestCode(calls),
      ),
      CodeLoader.screen(TaskBoardScreenDef, async () => new TaskBoardCode()),
      CodeLoader.screen(
        TaskExtraScreenDef,
        async () => new TaskExtraCode(calls),
      ),
    ]),
  ]);
