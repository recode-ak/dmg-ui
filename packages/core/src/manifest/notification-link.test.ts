import { describe, expect, test } from 'bun:test';
import { CompleteTaskUcDef, TaskErrors } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import type { NotificationSpec } from './notification-def';
import { NotificationLink } from './notification-link';

// Действие-ссылка уведомления (D-UI-168): `link` — путь к строковому полю
// `data` уведомления. Нормализация несёт путь; ссылка вместе с UC, входом,
// перехватами или ответом — бросок конструктора `NotificationDef`.

const complete = {
  label: 'Выполнить',
  description: 'Отмечает задачу выполненной.',
  uc: CompleteTaskUcDef,
  input: { taskId: 'taskId' },
  reply: 'Готово.',
} as const;

const join = {
  label: 'Войти в группу',
  description: 'Ссылка на приглашение группы.',
  link: 'group.invite',
} as const;

const InviteNotificationDef = UiScene.notification('inviteNote', {
  data: v.object({
    group: v.object({ invite: v.pipe(v.string(), v.description('Адрес')) }),
  }),
  actions: { join, complete },
});

describe('NotificationDef — действие-ссылка', () => {
  test('ссылка — NotificationLink с путём; действие с UC — NotificationAction', () => {
    const { join: link, complete: action } = InviteNotificationDef.actions;

    expect(link).toBeInstanceOf(NotificationLink);
    expect(link && 'link' in link ? link.link : undefined).toBe('group.invite');
    expect(action && !('link' in action) ? action.uc : undefined).toBe(
      CompleteTaskUcDef,
    );
  });

  test('нормализация: ссылка — имя, тексты и путь; действие с UC — как раньше, в порядке спеки', () => {
    expect(InviteNotificationDef.normalize().actions).toEqual([
      {
        name: 'join',
        label: 'Войти в группу',
        description: 'Ссылка на приглашение группы.',
        link: 'group.invite',
      },
      {
        name: 'complete',
        label: 'Выполнить',
        description: 'Отмечает задачу выполненной.',
        uc: 'completeTask',
        input: { taskId: 'taskId' },
        catches: [],
        reply: 'Готово.',
      },
    ]);
  });

  test('адрес по данным: заполненная строка по пути, иначе undefined', () => {
    const link = new NotificationLink('join', join);

    expect(link.filled({ group: { invite: 'example.org/join/1' } })).toBe(
      'example.org/join/1',
    );
    expect(link.filled({ group: { invite: '' } })).toBeUndefined();
    expect(link.filled({ group: { invite: null } })).toBeUndefined();
    expect(link.filled({ group: {} })).toBeUndefined();
    expect(link.filled({})).toBeUndefined();
  });
});

describe('NotificationDef — ссылка вместе с исполнением — бросок конструктора', () => {
  test.each<[string, Readonly<Record<string, unknown>>]>([
    ['uc', { uc: CompleteTaskUcDef }],
    ['input', { input: { taskId: 'taskId' } }],
    ['catches', { catches: [TaskErrors.ALREADY_DONE] }],
    ['reply', { reply: 'Готово.' }],
  ])('link и %s — бросок с именами уведомления и действия', (key, extra) => {
    // Смешение запрещено типом спеки: рантайм-проверка ловит спеку без типов.
    const actions = {
      join: { ...join, ...extra },
    } as unknown as NotificationSpec['actions'];

    expect(() => UiScene.notification('inviteNote', { actions })).toThrow(
      `Уведомление inviteNote, действие join: link и ${key} вместе — ссылка ведёт наружу и не исполняется`,
    );
  });
});

describe('NotificationDef — путь ссылки пустой или с пустым шагом — бросок конструктора', () => {
  test.each(['', 'a..b', '.a', 'a.'])(
    'путь link «%s» — бросок с именами уведомления и действия',
    (link) => {
      expect(() =>
        UiScene.notification('inviteNote', {
          actions: { join: { ...join, link } },
        }),
      ).toThrow(
        `Уведомление inviteNote, действие join: путь link «${link}» пустой или с пустым шагом`,
      );
    },
  );
});
