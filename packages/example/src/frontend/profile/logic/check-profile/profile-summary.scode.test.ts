import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import {
  GetUserUcDef,
  ListTasksUcDef,
  UserErrors,
} from 'dmg-core/testing/example';
import { RuntimeKit, requestTrace } from 'dmg-ui/testing/fixtures';
import { OWNER, ProfileSummaryScreenDef } from '../../../../platform/ui';

// Профиль: загрузка `getUser` по субъекту беседы, разделы других модулей и
// выход. Своих переходов в модули-потребители у профиля нет: карточку
// открывает вариант вклада users (account-section.pcode.test.ts).

const me = { uuid: OWNER, hasRole: () => false };
const trace = requestTrace('r-profile');

const open = (kit: RuntimeKit) =>
  kit.runtime.open(
    ProfileSummaryScreenDef.at({}),
    RuntimeKit.options({ subject: me }),
  );

describe('экран profileSummary', () => {
  test('загрузка зовёт getUser с uuid субъекта, затем разделы других модулей', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));

    const instance = await open(kit);

    expect(kit.ucs.calls).toEqual([
      {
        module: 'users',
        uc: 'getUser',
        input: { userId: OWNER },
        requestId: 'r-open',
      },
      { module: 'todo', uc: 'listTasks', input: {}, requestId: 'r-open' },
    ]);
    expect(instance.view()).toMatchObject({
      status: 'ready',
      data: {
        userId: OWNER,
        active: true,
        // Порядок разделов — порядок ключей набора: модуль задач, затем
        // пользователей.
        sections: [
          {
            plug: 'tasksSection',
            key: 'tasks',
            texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 1'] },
            given: { userId: OWNER },
          },
          {
            plug: 'accountSection',
            key: 'account',
            texts: { title: '👤 Учётная запись' },
            given: { userId: OWNER },
          },
        ],
      },
    });
  });

  test('варианты разделов — действия профиля в порядке разделов; без открытых задач раздела задач нет', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
    const names = async () =>
      (await open(kit)).view().actions.map((action) => action.name);
    const ACCOUNT = ['accountSection.card', 'accountSection.page'];

    expect(await names()).toEqual([
      'close',
      'tasksSection.completeAll',
      'tasksSection.add',
      ...ACCOUNT,
    ]);

    kit.ucs.answer(ListTasksUcDef, ok([]));
    expect(await names()).toEqual(['close', ...ACCOUNT]);
  });

  test('без субъекта — отказ UNAUTHORIZED, UC не зовутся', async () => {
    const kit = new RuntimeKit();

    const instance = await kit.runtime.open(
      ProfileSummaryScreenDef.at({}),
      RuntimeKit.options({ subject: undefined }),
    );

    expect(instance.view()).toMatchObject({
      status: 'refused',
      refusal: { code: CoreErrors.UNAUTHORIZED.code },
    });
    expect(kit.ucs.calls).toEqual([]);
  });

  test('отказ getUser отдаётся как отказ загрузки', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(
      GetUserUcDef,
      err(ErrorDef.serialize(UserErrors.NOT_FOUND.make({ userId: OWNER }))),
    );

    const instance = await open(kit);

    expect(instance.view()).toMatchObject({ status: 'refused' });
  });

  test('close завершает экран выходом closed', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
    const instance = await open(kit);

    expect(await instance.act({ action: 'close', revision: 1, trace })).toEqual(
      { kind: 'exited', exit: 'closed' },
    );
  });
});
