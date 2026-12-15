import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import { CompleteTaskUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { NotificationDef } from './notification-def';

// Заметка действия уведомления: объявлена в Def уведомления, как заметка
// экрана; код уведомления выбирает её по выходу UC действия, канал правит
// показанное уведомление её текстом.

const NotedNotificationDef = NotificationDef.define({
  ...UiScene.notificationSpec('noted'),
  actions: {
    accept: {
      label: 'Принять',
      description: 'Принимает задачу.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Принято.',
    },
  },
  notes: {
    moved: {
      label: 'Принято. Следующая — «{next}».',
      description: 'Очередь сдвинулась.',
      data: v.object({ next: v.pipe(v.string(), v.description('Следующая')) }),
    },
    last: { label: 'Принято, очередь пуста.', description: 'Очереди нет.' },
  },
});
const { moved, last } = NotedNotificationDef.notes;

describe('NotificationNote', () => {
  test('with() по схеме — значение заметки с уведомлением, именем и данными', () => {
    expect(moved.with({ next: 'Сыр' })).toEqual({
      notification: NotedNotificationDef,
      note: 'moved',
      data: { next: 'Сыр' },
    });
  });

  test('заметка без схемы данных — значение без данных', () => {
    expect(last.with()).toEqual({
      notification: NotedNotificationDef,
      note: 'last',
    });
  });

  test('данные не по схеме — бросок с именем уведомления и заметки', () => {
    expect(() => moved.with({ next: 7 })).toThrow('noted.moved');
  });

  test('текст — подпись с подстановками из данных; пустой — undefined', () => {
    expect(moved.text({ next: 'Сыр' })).toBe('Принято. Следующая — «Сыр».');
    expect(last.text(undefined)).toBe('Принято, очередь пуста.');
    const Blank = NotificationDef.define({
      ...UiScene.notificationSpec('blank'),
      notes: {
        who: {
          label: '{name}',
          description: 'Имя.',
          data: v.object({ name: v.optional(v.string()) }),
        },
      },
    });
    expect(Blank.notes.who.text({})).toBeUndefined();
  });

  test('нормализованная форма — тексты и JSON Schema данных, как у заметки экрана', () => {
    expect(last.normalize()).toEqual({
      name: 'last',
      label: 'Принято, очередь пуста.',
      description: 'Очереди нет.',
      data: undefined,
    });
    expect(moved.normalize().data).toMatchObject({ type: 'object' });
  });

  test('уведомление: схемы заметок в schemas(), заметки в normalize()', () => {
    expect(NotedNotificationDef.schemas().map(([name]) => name)).toEqual([
      'data',
      'note.moved.data',
    ]);
    expect(NotedNotificationDef.normalize().notes?.map((n) => n.name)).toEqual([
      'moved',
      'last',
    ]);
  });

  test('уведомление без заметок — notes пуст, ключа notes в нормализованной форме нет', () => {
    const Plain = UiScene.notification('plain');
    expect(Plain.notes).toEqual({});
    expect(Plain.normalize()).not.toHaveProperty('notes');
  });

  test('значение F.secret в бросок не попадает (ERR-07)', () => {
    const Secret = NotificationDef.define({
      ...UiScene.notificationSpec('secret'),
      notes: {
        code: {
          label: 'Код принят.',
          description: 'Код.',
          data: v.object({
            code: v.pipe(F.secret(v.string()), v.regex(/^[A-Z]{4}$/)),
          }),
        },
      },
    });
    expect(() => Secret.notes.code.with({ code: 'tajna-42' })).not.toThrow(
      'tajna-42',
    );
  });
});
