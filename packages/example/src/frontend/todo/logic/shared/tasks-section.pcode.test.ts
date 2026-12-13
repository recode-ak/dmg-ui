import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  GetUserUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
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
// успеха и когда задачу выполнили раньше.

const me = { uuid: OWNER, hasRole: () => false };
const trace = requestTrace('r-section');
const COMPLETE_ALL = {
  action: 'tasksSection.completeAll',
  revision: 1,
  confirmed: true,
  trace,
} as const;

/** Профиль владельца с ответом `listTasks` — `listed`. */
const profileWith = async (
  listed: Parameters<RuntimeKit['ucs']['answer']>[1],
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

    expect(profile.view().data).toMatchObject({
      sections: [
        {
          texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 2'] },
          variants: [
            {
              action: 'tasksSection.completeAll',
              label: '✅ Выполнить все',
              effect: 'отметит выполненными открытые задачи: 2',
            },
          ],
          data: { open: 2, ids: [TASK_A, TASK_B] },
        },
      ],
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
    });
  });
});

describe('раздел задач в профиле — дела нет или чтение сломано', () => {
  test('дело ушло: открытых задач владельца нет — раздела нет, профиль открыт', async () => {
    const { profile } = await profileWith(
      ok([taskState({ uuid: TASK_A, title: 'Хлеб', status: 'done' })]),
    );

    expect(profile.view()).toMatchObject({ data: { sections: [] } });
  });

  test('отказ чтения — дефект: профиль не открыт', async () => {
    const { profile } = await profileWith(
      err(ErrorDef.serialize(CoreErrors.SERVER_INTERNAL.make())),
    );

    expect(profile.view()).toMatchObject({
      status: 'refused',
      refusal: { code: 'SERVER_INTERNAL' },
    });
  });
});
