import { describe, expect, test } from 'bun:test';
import { ErrorDef, err, ok } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { NotificationRecipients } from './notification-recipients';
import { UiScene } from './ui-arch';

// Тестовый помощник получателей уведомления (D-UI-166): кому уйдёт
// уведомление по манифесту и payload — без сервера, исполнителя и каналов.
// `from: 'payload'` читает поля payload; `from: 'query'` спрашивает ответ UC
// получателей у теста (`answer`) и показывает, с каким входом он вызван;
// `from: 'place'` — места. Правила — те же, что у доставки (`RecipientList`).

const assigned = UiScene.notification('taskAssigned', {
  recipients: { from: 'payload', fields: ['assigneeId', 'ownerId'] },
});

const completed = UiScene.notification('taskCompleted', {
  recipients: {
    from: 'query',
    uc: GetTaskAssigneeUcDef,
    input: { taskId: 'taskId' },
    fields: ['assigneeId'],
  },
});

const placed = UiScene.notification('taskPlaced', {
  event: TaskEvents.assigned,
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
  data: v.object({ title: v.string() }),
});

const set = new UiScene({
  screens: [],
  notifications: [assigned, completed, placed],
}).set;

describe('NotificationRecipients — из payload', () => {
  test('uuid из полей payload по порядку полей, без повторов и пустых', async () => {
    const recipients = new NotificationRecipients({ set });

    expect(
      await recipients.of(assigned, {
        assigneeId: 'u-1',
        ownerId: 'u-2',
        taskId: 't-1',
      }),
    ).toEqual(ok(['u-1', 'u-2']));
    expect(
      await recipients.of(assigned, { assigneeId: 'u-1', ownerId: 'u-1' }),
    ).toEqual(ok(['u-1']));
    expect(
      await recipients.of(assigned, { assigneeId: '', ownerId: 7 }),
    ).toEqual(ok([]));
  });

  test('ответ UC не нужен: query не вызывается', async () => {
    const recipients = new NotificationRecipients({ set });

    await recipients.of(assigned, { assigneeId: 'u-1' });

    expect(recipients.queries).toEqual([]);
  });
});

describe('NotificationRecipients — из query', () => {
  test('вход UC — из полей payload по манифесту; uuid — из выхода UC', async () => {
    const recipients = new NotificationRecipients({
      set,
      answer: () => ok({ assigneeId: 'u-9' }),
    });

    expect(
      await recipients.of(completed, { taskId: 't-1', other: 'x' }),
    ).toEqual(ok(['u-9']));
    expect(recipients.queries).toEqual([
      { uc: 'getTaskAssignee', input: { taskId: 't-1' } },
    ]);
  });

  test('массив строк выхода — uuid каждой строки; отказ UC — err', async () => {
    const rows = new NotificationRecipients({
      set,
      answer: () => ok([{ assigneeId: 'u-1' }, { assigneeId: 'u-2' }]),
    });
    const refused = new NotificationRecipients({
      set,
      answer: () =>
        err(
          ErrorDef.serialize(
            TaskErrors.NOT_FOUND.make({ taskId: testUuid(1) }),
          ),
        ),
    });

    expect(await rows.of(completed, { taskId: 't-1' })).toEqual(
      ok(['u-1', 'u-2']),
    );
    const result = await refused.of(completed, { taskId: 't-1' });
    expect(result.ok).toBe(false);
  });

  test('без answer у query — бросок с именами уведомления и UC', async () => {
    const recipients = new NotificationRecipients({ set });

    await expect(recipients.of(completed, { taskId: 't-1' })).rejects.toThrow(
      'NotificationRecipients: уведомление taskCompleted берёт получателей из query getTaskAssignee — задайте answer',
    );
  });
});

describe('NotificationRecipients — места', () => {
  test('без answer у места — бросок про места', async () => {
    const recipients = new NotificationRecipients({ set });

    await expect(
      recipients.placesOf(placed, { taskId: 't-1' }),
    ).rejects.toThrow(
      'NotificationRecipients: уведомление taskPlaced берёт места из query getTask — задайте answer',
    );
  });

  test('placesOf — пары { community, topic } из выхода query', async () => {
    const recipients = new NotificationRecipients({
      set,
      answer: () =>
        ok([
          { community: 'students', topic: 't-1' },
          { community: 'students', topic: '' },
        ]),
    });

    expect(await recipients.placesOf(placed, { taskId: 't-1' })).toEqual(
      ok([{ community: 'students', topic: 't-1' }]),
    );
  });
});

describe('NotificationRecipients — уведомление вне набора', () => {
  test('бросок: тест не проверяет то, чего доставка не знает', async () => {
    const stray = UiScene.notification('stray', {
      recipients: { from: 'payload', fields: ['assigneeId'] },
    });
    const recipients = new NotificationRecipients({ set });

    await expect(recipients.of(stray, { assigneeId: 'u-1' })).rejects.toThrow(
      'NotificationRecipients: уведомления stray нет в наборе',
    );
  });
});
