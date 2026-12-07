import { describe, expect, test } from 'bun:test';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiStoryDiagram } from './ui-story-diagram';
import { UiStoryDocs } from './ui-story-docs';

const NOT_BY_SCHEMA = '_Свойства не по схеме `dmg-ui` — раздел не построен._';

/** Строки раздела без пустых: порядок и текст, без привязки к разметке пробелов. */
const sectionOf = (sketch: UiGraphSketch, story: string): string[] => {
  const graph = sketch.build();
  return new UiStoryDocs()
    .section(UiGraphSketch.nodeOf(graph, story), UiGraphSketch.context(graph))
    .filter((line) => line !== '');
};

const at = (text: string, needle: string | RegExp): number => {
  const index =
    typeof needle === 'string' ? text.indexOf(needle) : text.search(needle);
  if (index < 0) throw new Error(`Нет вхождения ${String(needle)}`);
  return index;
};

const lineWith = (text: string, needle: string): string => {
  const found = text.split('\n').find((line) => line.includes(needle));
  if (found === undefined) throw new Error(`Нет строки с «${needle}»`);
  return found;
};

describe('UiStoryDocs: файл сторис на учебном наборе', () => {
  const files = new ExampleUiState().files();
  const finish = files.get('exampleUi/todo/finishTasks.md') ?? '';

  test('порядок: шапка, «Вход», «Переходы», «Свойства», «Связи»', () => {
    const header = at(finish, 'Пользователь отмечает задачи выполненными.');
    const entry = at(finish, '## Вход');
    const moves = at(finish, '## Переходы');
    const props = at(finish, '## Свойства');
    const edges = at(finish, '## Связи');

    expect(header).toBeLessThan(entry);
    expect(entry).toBeLessThan(moves);
    expect(moves).toBeLessThan(props);
    expect(props).toBeLessThan(edges);
  });

  test('«Вход»: старт ссылкой на экран', () => {
    expect(lineWith(finish, 'Старт:')).toBe(
      '- Старт: [Мои задачи](taskList.md)',
    );
  });

  test('«Вход»: вход приложения с именем и действие экрана — ссылкой на строку действия и на экран-хозяин', () => {
    expect(lineWith(finish, 'Вход приложения')).toBe(
      '- Вход приложения [Учебное приложение в подставном канале](../../index.md#exampleStub) (`start`) → [Мои задачи](taskList.md)',
    );
    expect(lineWith(finish, 'Действие [Мои задачи](mainMenu.md#')).toBe(
      '- Действие [Мои задачи](mainMenu.md#exampleUi/todo/mainMenu/tasks) на экране [Начать работу](mainMenu.md) → [Мои задачи](taskList.md)',
    );
  });

  test('«Вход»: уведомление — со ссылкой на событие в каталоге событий', () => {
    const follow = files.get('exampleUi/todo/followAssigned.md') ?? '';

    const line = lineWith(follow, 'Уведомление [Тебе назначена задача]');

    expect(line).toContain('(taskAssigned.md), событие [');
    expect(line).toContain('(../../events.md#example/todo/task/assigned)');
    expect(line).toEndWith('→ [Назначенные мне](assignedTasks.md)');
  });

  test('«Вход»: сторис без входов снаружи — константа', () => {
    const start = files.get('exampleUi/todo/startWork.md') ?? '';

    expect(start).toContain('Входов снаружи нет.');
    expect(start).not.toContain('Вход приложения');
  });

  test('«Вход»: пустой startsFrom отделён пустой строкой, а не склеен с пунктом «Старт»', () => {
    const start = files.get('exampleUi/todo/startWork.md') ?? '';
    const lines = start.split('\n');
    const startLine = lines.indexOf('- Старт: [Начать работу](mainMenu.md)');

    expect(lines[startLine + 1]).toBe('');
    expect(lines[startLine + 2]).toBe('Входов снаружи нет.');
  });

  test('блок JSON startsFrom в свойствах остался', () => {
    expect(finish).toContain('### `startsFrom`');
  });
});

describe('UiStoryDocs.section на вручную собранном графе', () => {
  const entries = [
    { via: 'entry', from: 'ui', screen: UiGraphSketch.id('a'), name: 'home' },
    {
      via: 'notification',
      from: UiGraphSketch.id('note'),
      screen: UiGraphSketch.id('a'),
      event: 'dom/mod/agg/happened',
    },
    {
      via: 'action',
      from: `${UiGraphSketch.id('other')}/go`,
      screen: UiGraphSketch.id('a'),
    },
    {
      via: 'redirect',
      from: UiGraphSketch.id('t'),
      screen: UiGraphSketch.id('a'),
    },
  ];
  const full = new UiGraphSketch()
    .screen('a')
    .screen('other')
    .action('other', 'go', 'Дальше')
    .story('s', UiGraphSketch.id('a'), ['a'], entries);

  test('«Вход»: старт и по строке на запись в порядке props, формат по виду входа', () => {
    const lines = sectionOf(full, UiGraphSketch.id('s'));

    expect(lines.slice(0, 6)).toEqual([
      '## Вход',
      '- Старт: «ui/m/a»',
      '- Вход приложения «ui» (`home`) → «ui/m/a»',
      '- Уведомление «ui/m/note», событие «dom/mod/agg/happened» → «ui/m/a»',
      '- Действие «ui/m/other/go» на экране «ui/m/other» → «ui/m/a»',
      '- Исход сторис «ui/m/t» → «ui/m/a»',
    ]);
  });

  test('«Переходы»: заголовок и диаграмма в ограде блока', () => {
    const graph = full.build();
    const diagram = new UiStoryDiagram(graph).lines(UiGraphSketch.id('s'));

    const lines = sectionOf(full, UiGraphSketch.id('s'));

    expect(lines.slice(6)).toEqual([
      '## Переходы',
      '```mermaid',
      ...diagram,
      '```',
    ]);
  });

  test('пустой startsFrom — константа вместо записей', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(sectionOf(sketch, UiGraphSketch.id('s')).slice(0, 3)).toEqual([
      '## Вход',
      '- Старт: «ui/m/a»',
      'Входов снаружи нет.',
    ]);
  });

  test('свойства не по схеме — одна константа вместо раздела, без падения', () => {
    const sketch = new UiGraphSketch().node('story', UiGraphSketch.id('bad'), {
      start: 5,
    });

    expect(sectionOf(sketch, UiGraphSketch.id('bad'))).toEqual([NOT_BY_SCHEMA]);
  });
});
