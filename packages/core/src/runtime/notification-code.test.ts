import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import type { TaskAssignedNotificationDef } from 'dmg-ui/example';
import { ReadStub } from '../../testing/read-stub';
import { NotificationCode } from './notification-code';
import type {
  NotificationLoadContext,
  NotificationPayloadOf,
} from './notification-code.types';

type Note = typeof TaskAssignedNotificationDef;

/** Второй аргумент `links` — тот же тип payload события. */
type LinksPayload = Parameters<NonNullable<NotificationCode<Note>['links']>>[1];

const payload: NotificationPayloadOf<Note> = {
  taskId: 't-1',
  ownerId: 'u-2',
  assigneeId: 'u-1',
};

/** Код читает payload события без приведения: тип — из схемы события Def. */
class TypedCode extends NotificationCode<Note> {
  override async load({ payload }: NotificationLoadContext<Note>) {
    const taskId: string = payload.taskId;
    // @ts-expect-error — такого поля в payload события нет (TST-10)
    payload.missing;
    return ok({ title: taskId });
  }
}

describe('NotificationCode — тип payload из события Def', () => {
  test('load видит поля payload события', async () => {
    const { read, plugs } = new ReadStub();
    const loaded = await new TypedCode().load({ payload, read, plugs });

    expect(loaded).toEqual(ok({ title: 't-1' }));
  });

  test('links получает payload события: неполный payload — ошибка типа (TST-10)', () => {
    const full: LinksPayload = payload;
    // @ts-expect-error — без ownerId и assigneeId payload не по событию
    const partial: LinksPayload = { taskId: 't-1' };

    expect([full, partial]).toHaveLength(2);
  });
});
