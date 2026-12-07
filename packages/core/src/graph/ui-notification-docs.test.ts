import { describe, expect, test } from 'bun:test';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiNotificationDocs } from './ui-notification-docs';

const NOT_BY_SCHEMA = '_Свойства не по схеме `dmg-ui` — раздел не построен._';

const sectionOf = (sketch: UiGraphSketch, id: string): string[] => {
  const graph = sketch.build();
  return new UiNotificationDocs()
    .section(UiGraphSketch.nodeOf(graph, id), UiGraphSketch.context(graph))
    .filter((line) => line !== '');
};

const lineWith = (text: string, needle: string): string => {
  const found = text.split('\n').find((line) => line.includes(needle));
  if (found === undefined) throw new Error(`Нет строки с «${needle}»`);
  return found;
};

const ID = UiGraphSketch.id('note');

describe('UiNotificationDocs: файл на учебном наборе', () => {
  const files = new ExampleUiState().files();

  test('объявляет вид notification', () => {
    expect(new UiNotificationDocs().kind).toBe('notification');
  });

  test('payload: событие и экран ссылками, получатели — поля payload', () => {
    const text = files.get('exampleUi/todo/taskAssigned.md') ?? '';

    expect(text).toContain('## Кому и когда');
    expect(lineWith(text, 'Событие:')).toMatch(
      /^- Событие: \[.+\]\(\.\.\/\.\.\/events\.md#example\/todo\/task\/assigned\)$/,
    );
    expect(lineWith(text, 'Получатели:')).toBe(
      '- Получатели: из payload события, поля `assigneeId`',
    );
    expect(lineWith(text, 'Экран:')).toBe(
      '- Экран: [Назначенные мне](assignedTasks.md)',
    );
  });

  test('query: выход UC из ребра recipients, вход «поле UC ← payload», поля выхода', () => {
    const text = files.get('exampleUi/todo/taskCompleted.md') ?? '';

    expect(lineWith(text, 'Получатели:')).toBe(
      '- Получатели: выход UC [Исполнитель задачи](../../example/todo/getTaskAssignee.md) (ребро `recipients`), вход: `taskId` ← payload `taskId`; поля выхода `assigneeId`',
    );
  });

  test('блок JSON recipients в свойствах остался', () => {
    const text = files.get('exampleUi/todo/taskCompleted.md') ?? '';

    expect(text).toContain('### `recipients`');
  });

  test('раздел стоит после шапки и перед свойствами и связями', () => {
    const text = files.get('exampleUi/todo/taskCompleted.md') ?? '';

    const section = text.indexOf('## Кому и когда');

    expect(text.indexOf('Исполнитель узнаёт, что')).toBeLessThan(section);
    expect(section).toBeLessThan(text.indexOf('## Свойства'));
    expect(section).toBeLessThan(text.indexOf('## Связи'));
  });
});

describe('UiNotificationDocs.section на вручную собранном графе', () => {
  test('place: место по выходу UC, поля сообщества и темы, вход', () => {
    const sketch = new UiGraphSketch().screen('a').notification(
      'note',
      {
        from: 'place',
        input: { courseId: 'courseId', groupId: 'group' },
        place: { community: 'communityKey', topic: 'topicHandle' },
      },
      {
        event: 'dom/mod/agg/happened',
        screen: UiGraphSketch.id('a'),
        uc: 'dom/mod/getPlace',
      },
    );

    expect(sectionOf(sketch, ID)).toEqual([
      '## Кому и когда',
      '- Событие: «dom/mod/agg/happened»',
      '- Получатели: место по выходу UC «dom/mod/getPlace»: сообщество — поле `communityKey`, тема — поле `topicHandle`; вход: `courseId` ← payload `courseId`, `groupId` ← payload `group`',
      '- Экран: «ui/m/a»',
    ]);
  });

  test('нет ребра links — «Экран: нет»', () => {
    const sketch = new UiGraphSketch().notification(
      'note',
      { from: 'payload', fields: ['a', 'b'] },
      { event: 'dom/mod/agg/happened' },
    );

    expect(sectionOf(sketch, ID)).toEqual([
      '## Кому и когда',
      '- Событие: «dom/mod/agg/happened»',
      '- Получатели: из payload события, поля `a`, `b`',
      '- Экран: нет',
    ]);
  });

  test('свойства не по схеме — одна константа вместо раздела, без падения', () => {
    const sketch = new UiGraphSketch().node('notification', ID, {
      recipients: 1,
    });

    expect(sectionOf(sketch, ID)).toEqual([NOT_BY_SCHEMA]);
  });
});
