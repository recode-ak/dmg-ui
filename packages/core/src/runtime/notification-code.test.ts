import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  GetTaskUcDef,
} from 'dmg-core/testing/example';
import type { TaskAssignedNotificationDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { ReadStub } from '../../testing/read-stub';
import { UiScene } from '../../testing/ui-arch';
import { NotificationDef } from '../manifest/notification-def';
import type { NotificationNoteValue } from '../manifest/notification-note.types';
import { NotificationCode } from './notification-code';
import type {
  NotificationDone,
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

const ORAL = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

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
    const loaded = await new TypedCode().load(
      new ReadStub().notificationContext({ payload, place: ORAL }),
    );

    expect(loaded).toEqual(ok({ title: 't-1' }));
  });

  test('links получает payload события: неполный payload — ошибка типа (TST-10)', () => {
    const full: LinksPayload = payload;
    // @ts-expect-error — без ownerId и assigneeId payload не по событию
    const partial: LinksPayload = { taskId: 't-1' };

    expect([full, partial]).toHaveLength(2);
  });
});

/** Код уведомления человеку видит место получателя (R-69). */
class PlacedCode extends NotificationCode<Note> {
  override async load({ place }: NotificationLoadContext<Note>) {
    const zone: string = place.timeZone;
    return ok({ title: zone });
  }
}

/** Уведомление в место: получатель — место сообщества, а не человек. */
const PlaceNotificationDef = NotificationDef.define({
  ...UiScene.notificationSpec('toPlace'),
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
});
type PlaceNote = typeof PlaceNotificationDef;

describe('NotificationCode — место получателя (R-69)', () => {
  test('уведомление человеку: place в контексте — место получателя', async () => {
    const loaded = await new PlacedCode().load(
      new ReadStub().notificationContext({ payload, place: ORAL }),
    );

    expect(loaded).toEqual(ok({ title: 'Asia/Oral' }));
  });

  test('уведомление человеку без места в стабе — ошибка типа; в место — места нет (TST-10)', () => {
    const stub = new ReadStub();
    // @ts-expect-error — уведомлению человеку нужно место получателя
    const bare = stub.notificationContext<Note>({ payload });
    const none: NotificationLoadContext<PlaceNote>['place'] = undefined;
    // @ts-expect-error — у уведомления в место места получателя нет
    const some: NotificationLoadContext<PlaceNote>['place'] = ORAL;

    expect([bare.payload, none, some]).toHaveLength(3);
  });
});

/** Уведомление с двумя действиями разных UC, ссылкой и заметками. */
const PairNotificationDef = NotificationDef.define({
  ...UiScene.notificationSpec('pair'),
  actions: {
    create: {
      label: 'Создать',
      description: 'Создаёт задачу.',
      uc: CreateTaskUcDef,
      input: { title: 'title' },
      reply: 'Создано.',
    },
    complete: {
      label: 'Выполнить',
      description: 'Выполняет задачу.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Выполнено.',
    },
    open: { label: 'Открыть', description: 'Адрес.', link: 'site' },
  },
  notes: {
    created: {
      label: 'Создана задача {taskId}.',
      description: 'Создана задача.',
      data: v.object({ taskId: v.string() }),
    },
  },
});
type Pair = typeof PairNotificationDef;

/** Код выбирает заметку по выходу UC: тип выхода — по действию. */
class PairCode extends NotificationCode<Pair> {
  override async load() {
    return ok({});
  }

  override done(done: NotificationDone<Pair>) {
    if (done.action === 'create') {
      const created: string = done.output.taskId;
      const title: string = done.input.title;
      return PairNotificationDef.notes.created.with({ taskId: created, title });
    }
    // @ts-expect-error — у выхода completeTask нет taskId (TST-10)
    done.output.taskId;
    return undefined;
  }
}

describe('NotificationCode — done по действию (заметка действия)', () => {
  test('done видит выход UC своего действия и выбирает заметку', () => {
    const value: NotificationNoteValue | undefined = new PairCode().done({
      action: 'create',
      input: { title: 'Хлеб' },
      output: { taskId: 't-9' },
    });

    expect(value).toEqual({
      notification: PairNotificationDef,
      note: 'created',
      data: { taskId: 't-9' },
    });
  });

  test('ссылки нет среди действий done; чужое имя действия — ошибка типа (TST-10)', () => {
    type Actions = NotificationDone<Pair>['action'];
    const names: readonly Actions[] = ['create', 'complete'];
    // @ts-expect-error — у ссылки исполнения нет, done её не получает
    const link: Actions = 'open';
    // @ts-expect-error — выход не по UC действия: у createTask есть taskId
    const wrong: NotificationDone<Pair> = {
      action: 'create',
      input: { title: 'Хлеб' },
      output: {},
    };

    expect([names, link, wrong]).toHaveLength(3);
  });

  test('у кода без done метода нет — исполнитель отвечает reply', () => {
    expect(new TypedCode().done).toBeUndefined();
  });
});
