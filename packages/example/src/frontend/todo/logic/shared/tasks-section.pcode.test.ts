import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  ErrorDef,
  err,
  type OutputOf,
  ok,
  type SerializedResult,
} from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  GetUserUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import type { PlugShow } from 'dmg-ui';
import { RuntimeKit, requestTrace } from 'dmg-ui/testing/fixtures';
import {
  OWNER,
  ProfileSummaryScreenDef,
  TASK_A,
  TASK_B,
  taskState,
} from '../../../../platform/ui';

// Раздел задач в «Моём профиле» (вклад модуля задач в место профиля):
// открытые задачи владельца профиля, «Выполнить все» с заметкой после
// успеха и когда задачу выполнили раньше, «Добавить задачу» с вводом
// названия. Разделы других модулей тест не смотрит.

const me = { uuid: OWNER, hasRole: () => false };
const trace = requestTrace('r-section');
const COMPLETE_ALL = {
  action: 'tasksSection.completeAll',
  revision: 1,
  confirmed: true,
  trace,
} as const;

/** Разделы профиля в данных вида. */
type Sections = { readonly sections: readonly PlugShow[] };

/** Раздел задач в данных вида профиля; нет — `undefined`. */
const tasksOf = (view: { readonly data?: unknown }) =>
  (view.data as Sections).sections.find(
    (section) => section.plug === 'tasksSection',
  );

/** Профиль владельца с ответом `listTasks` — `listed`. */
const profileWith = async (
  listed: SerializedResult<OutputOf<typeof ListTasksUcDef>>,
) => {
  const kit = new RuntimeKit();
  kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
  kit.ucs.answer(ListTasksUcDef, listed);
  const profile = await kit.runtime.open(
    ProfileSummaryScreenDef.at({}),
    RuntimeKit.options({ subject: me }),
  );
  return { kit, profile };
};

/** Профиль владельца: задачи — `listTasks`, две открытые свои, выполненная и чужая. */
const openProfile = async () => {
  const kit = new RuntimeKit();
  kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
  kit.ucs.answer(
    ListTasksUcDef,
    ok([
      taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open' }),
      taskState({ uuid: TASK_B, title: 'Молоко', status: 'open' }),
      taskState({ uuid: testUuid(8), title: 'Сыр', status: 'done' }),
      taskState({
        uuid: testUuid(9),
        title: 'Чужая',
        status: 'open',
        ownerId: testUuid(4),
      }),
    ]),
  );
  const profile = await kit.runtime.open(
    ProfileSummaryScreenDef.at({}),
    RuntimeKit.options({ subject: me }),
  );
  return { kit, profile };
};

describe('раздел задач в профиле', () => {
  test('показ — открытые задачи владельца профиля; «что будет» с их числом', async () => {
    const { profile } = await openProfile();

    expect(tasksOf(profile.view())).toEqual({
      plug: 'tasksSection',
      key: 'tasks',
      texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 2'] },
      variants: [
        {
          action: 'tasksSection.completeAll',
          label: '✅ Выполнить все',
          effect: 'отметит выполненными открытые задачи: 2',
        },
        {
          action: 'tasksSection.add',
          label: '➕ Добавить задачу',
          effect: 'добавит задачу в твой список',
        },
      ],
      given: { userId: OWNER },
      data: {
        open: 2,
        owned: [
          expect.objectContaining({ uuid: TASK_A }),
          expect.objectContaining({ uuid: TASK_B }),
        ],
      },
    });
  });

  test('«Выполнить все» — completeTasks по открытым задачам показа, заметка с их числом', async () => {
    const { kit, profile } = await openProfile();
    kit.ucs.answer(CompleteTasksUcDef, ok({}));

    const outcome = await profile.act(COMPLETE_ALL);

    expect(outcome).toEqual({
      kind: 'stayed',
      revision: 2,
      note: '✅ Выполнено задач: 2',
    });
    expect(
      kit.ucs.calls.find((call) => call.uc === CompleteTasksUcDef.name)?.input,
    ).toEqual({ taskIds: [TASK_A, TASK_B] });
  });

  test('«Добавить задачу» — по пределу открытых: три открытые — отключена причиной правила в виде и в показе', async () => {
    const { profile } = await profileWith(
      ok([
        taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open' }),
        taskState({ uuid: TASK_B, title: 'Молоко', status: 'open' }),
        taskState({ uuid: testUuid(8), title: 'Сыр', status: 'open' }),
      ]),
    );
    const LIMIT = { kind: 'disabled', text: 'Слишком много открытых задач' };

    expect(
      profile
        .view()
        .actions.find((action) => action.name === 'tasksSection.add')
        ?.availability,
    ).toMatchObject(LIMIT);
    expect(
      tasksOf(profile.view())?.variants.find(
        (variant) => variant.action === 'tasksSection.add',
      )?.disabled,
    ).toBe(LIMIT.text);
    expect(
      await profile.act({
        action: 'tasksSection.add',
        input: { title: 'Чай' },
        revision: 1,
        trace,
      }),
    ).toMatchObject({ kind: 'unavailable' });
  });

  test('«Добавить задачу» — поле названия из входа; пустое — замечание на поле; createTask и заметка', async () => {
    const { kit, profile } = await openProfile();
    kit.ucs.answer(CreateTaskUcDef, ok({ taskId: testUuid(7) }));
    const add = (title: string) =>
      profile.act({
        action: 'tasksSection.add',
        input: { title },
        revision: 1,
        trace,
      });

    expect(
      profile
        .view()
        .actions.find((action) => action.name === 'tasksSection.add')
        ?.fields.map((field) => field.name),
    ).toEqual(['title']);
    expect(await add('')).toMatchObject({
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Название не может быть пустым' }],
    });
    expect(await add('Сыр')).toEqual({
      kind: 'stayed',
      revision: 2,
      note: '✅ Задача добавлена',
    });
    expect(
      kit.ucs.calls.find((call) => call.uc === CreateTaskUcDef.name)?.input,
    ).toEqual({ title: 'Сыр' });
  });

  test('задачу выполнили раньше — заметка отказа, профиль на месте', async () => {
    const { kit, profile } = await openProfile();
    kit.ucs.answer(
      CompleteTasksUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );

    expect(await profile.act(COMPLETE_ALL)).toEqual({
      kind: 'stayed',
      revision: 2,
      note: 'ℹ️ Часть задач уже выполнена — раздел обновлён.',
      caught: expect.objectContaining({
        code: TaskErrors.ALREADY_DONE.code,
      }),
    });
  });
});

describe('раздел задач в профиле — дела нет или чтение отказало', () => {
  test('дело ушло: открытых задач владельца нет — раздела нет, профиль открыт', async () => {
    const { profile } = await profileWith(
      ok([taskState({ uuid: TASK_A, title: 'Хлеб', status: 'done' })]),
    );

    expect(profile.view().status).toBe('ready');
    expect(tasksOf(profile.view())).toBeUndefined();
  });

  test('отказ чтения — отказ профиля с кодом чтения: в наблюдателе refused, не defect', async () => {
    const { kit, profile } = await profileWith(
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }),
        ),
      ),
    );

    expect(profile.view()).toMatchObject({
      status: 'refused',
      refusal: { code: 'SERVICE_UNAVAILABLE' },
    });
    expect(
      kit.observer.records.filter(
        (entry) => entry.kind === 'refused' || entry.kind === 'defect',
      ),
    ).toEqual([
      expect.objectContaining({
        kind: 'refused',
        code: 'SERVICE_UNAVAILABLE',
      }),
    ]);
  });
});
