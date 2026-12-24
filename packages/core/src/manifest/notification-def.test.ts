import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import {
  CompleteTaskUcDef,
  GetTaskUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from 'dmg-ui/example';
import { UiScene } from '../../testing/ui-arch';

describe('NotificationDef', () => {
  test('форма: событие, получатели, чтения, данные, ссылки, действия, заметки и примеры', () => {
    expect(TaskAssignedNotificationDef.normalize()).toEqual({
      dmg: 'notification',
      name: 'taskAssigned',
      label: 'Тебе назначена задача',
      description: 'Исполнитель узнаёт о назначенной ему задаче.',
      visible: false,
      event: 'todo.task.assigned',
      recipients: { from: 'payload', fields: ['assigneeId'] },
      audience: ['Исполнителю'],
      reads: ['listAssignedTasks'],
      data: toJsonSchema(TaskAssignedNotificationDef.data),
      links: ['assignedTasks'],
      actions: [
        {
          name: 'complete',
          label: 'Выполнить',
          description:
            'Исполнитель отмечает назначенную ему задачу выполненной.',
          uc: 'completeTask',
          input: { taskId: 'taskId' },
          catches: [TaskErrors.ALREADY_DONE.code],
          reply: 'Задача «{title}» выполнена.',
        },
        {
          name: 'details',
          label: 'Открыть задачу',
          description: 'Ссылка на задачу в учебном приложении.',
          // Путь адреса — поле примера; его форму проверяет notification-link.test.ts.
          link: expect.any(String),
        },
      ],
      notes: [TaskAssignedNotificationDef.notes.completed.normalize()],
      examples: ['sample'],
    });
  });

  test('действие без catches — перехватов нет; порядок действий — порядок ключей спеки', () => {
    const action = (label: string) => ({
      label,
      description: `${label}.`,
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово.',
    });
    const def = UiScene.notification('doneNote', {
      actions: { second: action('Второе'), first: action('Первое') },
    });

    expect(Object.keys(def.actions)).toEqual(['second', 'first']);
    const first = def.actions.first;
    expect(first && !('link' in first) ? first.catches : undefined).toEqual([]);
    expect(
      def.normalize().actions.map((a) => [a.name, !('link' in a) && a.catches]),
    ).toEqual([
      ['second', []],
      ['first', []],
    ]);
  });

  test('без actions в спеке — действий нет, normalize().actions пуст', () => {
    expect(TaskCompletedNotificationDef.actions).toEqual({});
    expect(TaskCompletedNotificationDef.normalize().actions).toEqual([]);
  });

  test('audience: Def хранит, нормализация отдаёт массивом; без поля ключа нет', () => {
    const audience = ['Студенту', 'Ментору потока'] as const;
    const def = UiScene.notification('lesson', { audience });

    expect(def.audience).toEqual(audience);
    expect(def.normalize().audience).toEqual([...audience]);
    const bare = UiScene.notification('bare');
    expect(bare.audience).toBeUndefined();
    expect(bare.normalize()).not.toHaveProperty('audience');
  });

  test.each(['', '  '])(
    'audience с пустой строкой «%s» — бросок с именем',
    (text) => {
      expect(() =>
        UiScene.notification('lesson', { audience: ['Студенту', text] }),
      ).toThrow('Уведомление lesson: в audience пустая строка');
    },
  );

  test('audience с повтором — бросок с именами уведомления и получателя', () => {
    expect(() =>
      UiScene.notification('lesson', { audience: ['Студенту', 'Студенту '] }),
    ).toThrow('Уведомление lesson: в audience «Студенту» дважды');
  });

  test('получатели из query — UC, вход и поля в форме', () => {
    expect(TaskCompletedNotificationDef.normalize().recipients).toEqual({
      from: 'query',
      uc: 'getTaskAssignee',
      input: { taskId: 'taskId' },
      fields: ['assigneeId'],
    });
  });

  test('получатели-место — UC именем, вход и имена полей места в форме', () => {
    const def = UiScene.notification('placeNote', {
      recipients: {
        from: 'place',
        uc: GetTaskUcDef,
        input: { taskId: 'taskId' },
        place: { community: 'community', topic: 'topic' },
      },
    });

    expect(def.normalize().recipients).toEqual({
      from: 'place',
      uc: 'getTask',
      input: { taskId: 'taskId' },
      place: { community: 'community', topic: 'topic' },
    });
  });
});

describe('NotificationDef — подпись ссылки на экран (R-32 п. 1)', () => {
  const stats = UiScene.screen('stats');
  const form = UiScene.screen('form');
  const def = UiScene.notification('remind', {
    links: () => [stats, { screen: form, label: '▶️ Продолжить анкету' }],
  });

  test('links() — экраны по порядку, со своей подписью и без', () => {
    expect(def.links()).toEqual([stats, form]);
  });

  test('linkLabel: своя подпись, иначе label экрана; экрана нет в links (и одноимённого) — undefined', () => {
    expect(def.linkLabel(form)).toBe('▶️ Продолжить анкету');
    expect(def.linkLabel(stats)).toBe('Экран stats');
    expect(def.linkLabel(UiScene.screen('form'))).toBeUndefined();
  });

  test('normalize: имена в links, свои подписи — в linkLabels', () => {
    const normalized = def.normalize();
    expect(normalized.links).toEqual(['stats', 'form']);
    expect(normalized.linkLabels).toEqual({ form: '▶️ Продолжить анкету' });
  });

  test('экран в links дважды — по первому вхождению: подпись, labelledLinks и linkLabels согласны', () => {
    const first = UiScene.notification('first', {
      links: () => [stats, { screen: stats, label: 'Своя' }],
    });
    expect(first.linkLabel(stats)).toBe('Экран stats');
    expect(first.labelledLinks()).toEqual([]);
    expect('linkLabels' in first.normalize()).toBe(false);

    const own = UiScene.notification('own', {
      links: () => [{ screen: stats, label: 'Своя' }, stats],
    });
    expect(own.linkLabel(stats)).toBe('Своя');
    expect(own.labelledLinks()).toEqual([{ screen: stats, label: 'Своя' }]);
    expect(own.normalize().linkLabels).toEqual({ stats: 'Своя' });
  });

  test('без своих подписей ключа linkLabels нет — форма прежняя', () => {
    const plain = UiScene.notification('plain', { links: () => [stats] });
    expect('linkLabels' in plain.normalize()).toBe(false);
    expect(plain.linkLabel(stats)).toBe('Экран stats');
  });
});
