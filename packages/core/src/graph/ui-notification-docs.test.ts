import { describe, expect, test } from 'bun:test';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiCode } from './ui-code';
import { UiNotificationDocs } from './ui-notification-docs';

const NOT_BY_SCHEMA = '_Свойства не по схеме `dmg-ui` — раздел не построен._';

const sectionOf = (sketch: UiGraphSketch, id: string): string[] => {
  const graph = sketch.build();
  return new UiNotificationDocs(new UiCode([]))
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

  test('payload: заголовок «Получатели» и одна строка; «Событие» и «Экран» ссылками — только в «Связях»', () => {
    const text = files.get('exampleUi/todo/taskAssigned.md') ?? '';

    expect(text).toContain(
      '## Получатели\n\nКому: Исполнителю\n\nиз payload события, поля `assigneeId`',
    );
    expect(text).toContain('→ Уведомляется событием: ');
    expect(lineWith(text, '→ Ведёт на экран:')).toContain(
      '[Назначенные мне](assignedTasks.md)',
    );
  });

  test('query: выход UC из ребра recipients, вход «поле UC ← payload», поля выхода', () => {
    const text = files.get('exampleUi/todo/taskCompleted.md') ?? '';

    expect(text).toContain(
      'выход UC [Исполнитель задачи](../../example/todo/getTaskAssignee.md) (ребро `recipients`), вход: `taskId` ← payload `taskId`; поля выхода `assigneeId`',
    );
  });

  test('«Свойства»: JSON recipients и audience не дублируют раздел, data остаётся', () => {
    for (const id of ['taskAssigned', 'taskCompleted']) {
      const text = files.get(`exampleUi/todo/${id}.md`) ?? '';
      const props = text.slice(text.indexOf('## Свойства'));

      expect(props).not.toContain('### `recipients`');
      expect(props).not.toContain('### `audience`');
      expect(props).toContain('### `data`');
    }
  });
});

describe('UiNotificationDocs.section на вручную собранном графе', () => {
  test('place: заголовок и одна строка — место по выходу UC, поля сообщества и темы, вход', () => {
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
      '## Получатели',
      'место по выходу UC «dom/mod/getPlace»: сообщество — поле `communityKey`, тема — поле `topicHandle`; вход: `courseId` ← payload `courseId`, `groupId` ← payload `group`',
    ]);
  });

  test('payload: поля события; ребер event и links нет — строк о них нет', () => {
    const sketch = new UiGraphSketch().notification('note', {
      from: 'payload',
      fields: ['a', 'b'],
    });

    expect(sectionOf(sketch, ID)).toEqual([
      '## Получатели',
      'из payload события, поля `a`, `b`',
    ]);
  });

  test('query без ребра recipients — «UC не указан», без «вход» и «поля выхода»', () => {
    const sketch = new UiGraphSketch().notification(
      'note',
      { from: 'query', input: { taskId: 'taskId' }, fields: ['assigneeId'] },
      { event: 'dom/mod/agg/happened' },
    );

    expect(sectionOf(sketch, ID)).toEqual([
      '## Получатели',
      'UC не указан — нет ребра `recipients`',
    ]);
  });

  test('place без ребра recipients — «UC не указан», а не «выход UC нет»', () => {
    const sketch = new UiGraphSketch().notification(
      'note',
      {
        from: 'place',
        input: { courseId: 'courseId' },
        place: { community: 'communityKey', topic: 'topicHandle' },
      },
      { event: 'dom/mod/agg/happened' },
    );

    expect(sectionOf(sketch, ID)[1]).toBe(
      'UC не указан — нет ребра `recipients`',
    );
  });

  test('audience: строка «Кому» перед способом, получатели через запятую', () => {
    const sketch = new UiGraphSketch().node('notification', ID, {
      recipients: { from: 'payload', fields: ['a'] },
      audience: ['Студенту', 'Ментору потока'],
      data: {},
      examples: [],
    });

    expect(sectionOf(sketch, ID)).toEqual([
      '## Получатели',
      'Кому: Студенту, Ментору потока',
      'из payload события, поля `a`',
    ]);
  });

  test('свойства не по схеме — одна константа вместо раздела, без падения', () => {
    const sketch = new UiGraphSketch().node('notification', ID, {
      recipients: 1,
    });

    expect(sectionOf(sketch, ID)).toEqual([NOT_BY_SCHEMA]);
  });
});
