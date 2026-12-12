import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import type { TaskAssignedNotificationDef } from 'dmg-ui/example';
import type { Address } from '../address/address';
import { NotificationCode } from './notification-code';
import type {
  NotificationLoadContext,
  NotificationPayloadOf,
} from './notification-code.types';

type Note = typeof TaskAssignedNotificationDef;

/** Код читает payload события без приведения: тип — из схемы события Def. */
class TypedCode extends NotificationCode<Note> {
  override async load({ payload }: NotificationLoadContext<Note>) {
    const taskId: string = payload.taskId;
    // @ts-expect-error — такого поля в payload события нет (TST-10)
    payload.missing;
    return ok({ title: taskId });
  }

  override links(
    _data: unknown,
    payload: { readonly taskId: string },
  ): readonly Address[] {
    return payload.taskId === '' ? [] : [];
  }
}

describe('NotificationCode — тип payload из события Def', () => {
  test('load видит поля payload события', async () => {
    const code = new TypedCode();
    const payload: NotificationPayloadOf<Note> = {
      taskId: 't-1',
      ownerId: 'u-2',
      assigneeId: 'u-1',
    };

    const loaded = await code.load({
      payload,
      read: (async () => ok({})) as never,
    });

    expect(loaded).toEqual(ok({ title: 't-1' }));
  });
});
