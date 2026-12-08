import { describe, expect, test } from 'bun:test';
import { EXAMPLE_CHANNELS, UiCodeFixture } from '../../testing/ui-code.fixture';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiCode } from './ui-code';
import { UiStoryDocs } from './ui-story-docs';

const NOT_BY_SCHEMA = '_Свойства не по схеме `dmg-ui` — раздел не построен._';

const CODES = new UiCode([]);

/** Строки раздела без пустых: порядок и текст, без привязки к разметке пробелов. */
const sectionOf = (sketch: UiGraphSketch, story: string): string[] => {
  const graph = sketch.build();
  return new UiStoryDocs(CODES)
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

/** Строки списка после заголовка `## Переходы` до следующего раздела. */
const movesOf = (doc: string): string[] => {
  const lines = doc.split('\n');
  const from = lines.indexOf('## Переходы');
  if (from < 0) throw new Error('Нет раздела «Переходы»');
  const rest = lines.slice(from + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l !== '');
};

describe('UiStoryDocs: файл сторис на учебном наборе', () => {
  const files = new ExampleUiState().files();
  const finish = files.get('exampleUi/todo/finishTasks.md') ?? '';

  test('порядок: описание, «Код:», «Вход», «Переходы», «Связи», «Свойства»', () => {
    const coded = new ExampleUiState({
      channels: EXAMPLE_CHANNELS,
      codePaths: new UiCodeFixture().paths([
        'src/platform/ui/todo/finish-tasks/finish-tasks.story.ts',
      ]),
    }).files();
    const doc = coded.get('exampleUi/todo/finishTasks.md') ?? '';

    const marks = [
      at(doc, 'Пользователь отмечает задачи выполненными.'),
      at(doc, 'Код: '),
      at(doc, '## Вход'),
      at(doc, '## Переходы'),
      at(doc, '## Связи'),
      at(doc, '## Свойства'),
    ];

    expect(marks).toEqual([...marks].sort((a, b) => a - b));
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
    expect(lineWith(finish, 'Действие [Мои задачи](mainMenu.md#')).toContain(
      '](mainMenu.md#tasks) на экране [Начать работу](mainMenu.md) → [Мои задачи](taskList.md)',
    );
  });

  test('«Вход»: уведомление — со ссылкой на событие в каталоге модуля', () => {
    const follow = files.get('exampleUi/todo/followAssigned.md') ?? '';

    const line = lineWith(follow, 'Уведомление [Тебе назначена задача]');

    expect(line).toContain('(taskAssigned.md), событие [');
    expect(line).toContain('(../../example/todo/events.md#task/assigned)');
    expect(line).toEndWith('→ [Назначенные мне](assignedTasks.md)');
  });

  test('«Вход»: сторис без входов — константа после пустой строки, без записей', () => {
    const start = files.get('exampleUi/todo/startWork.md') ?? '';
    const lines = start.split('\n');
    const startLine = lines.indexOf('- Старт: [Начать работу](mainMenu.md)');

    expect(lines[startLine + 1]).toBe('');
    expect(lines[startLine + 2]).toBe('Входов снаружи нет.');
    expect(start).not.toContain('Вход приложения');
  });

  test('«Свойства»: ни JSON startsFrom, ни дубля start; остальное на месте', () => {
    const props = finish.slice(at(finish, '## Свойства'));

    expect(props).not.toContain('### `startsFrom`');
    expect(props).not.toContain('- `start`:');
    expect(props).toContain('### `outcomes`');
    expect(props).toContain('- `goal`:');
  });

  test('«Переходы»: список по экрану-источнику вместо диаграммы', () => {
    expect(movesOf(finish)).toEqual([
      '- [Задача](taskCard.md) → [Мои задачи](taskList.md) (К списку)',
      '- [Мои задачи](taskList.md) → [Задача](taskCard.md) (Открыть задачу)',
    ]);
    expect(finish).not.toContain('mermaid');
    expect(finish).not.toContain('flowchart');
    expect(finish).not.toMatch(/\bn_[\w]*_2f/);
  });

  test('«Переходы»: цель вне сторис — ссылка на файл соседнего модуля', () => {
    const view = files.get('exampleUi/users/viewUser.md') ?? '';

    expect(movesOf(view)).toEqual([
      '- [Пользователь](userCard.md) → [Мои задачи](../todo/taskList.md) (К моим задачам)',
    ]);
  });

  test('«Переходы»: несколько целей одного источника — одна строка, цели по id', () => {
    const start = files.get('exampleUi/todo/startWork.md') ?? '';

    expect(movesOf(start)).toEqual([
      '- [Начать работу](mainMenu.md) → [Мой профиль](../profile/profileSummary.md) (Мой профиль), [Назначенные мне](assignedTasks.md) (Назначенные мне), [Мои задачи](taskList.md) (Мои задачи)',
    ]);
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
    .screen('b')
    .screen('other')
    .action('other', 'go', 'Дальше')
    .action('a', 'x', 'К б', UiGraphSketch.id('b'))
    .story('s', UiGraphSketch.id('a'), ['a', 'b'], entries);

  test('объявлены ключи, которые раздел выводит сам: start и startsFrom', () => {
    expect(new UiStoryDocs(CODES).owns).toEqual(['start', 'startsFrom']);
  });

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

  test('«Переходы»: после «Входа» заголовок и список, без ограды блока', () => {
    const lines = sectionOf(full, UiGraphSketch.id('s'));

    expect(lines.slice(6)).toEqual([
      '## Переходы',
      '- «ui/m/a» → «ui/m/b» (К б)',
    ]);
    expect(lines.join('\n')).not.toContain('```');
  });

  test('сторис без переходов: раздела «Переходы» нет, раздел кончается записями входа', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .story('s', UiGraphSketch.id('a'), ['a'], entries.slice(0, 1));

    expect(sectionOf(sketch, UiGraphSketch.id('s'))).toEqual([
      '## Вход',
      '- Старт: «ui/m/a»',
      '- Вход приложения «ui» (`home`) → «ui/m/a»',
    ]);
  });

  test('пустой startsFrom — константа вместо записей, пустой строкой от «Старт»', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .story('s', UiGraphSketch.id('a'), ['a']);
    const graph = sketch.build();

    const raw = new UiStoryDocs(CODES).section(
      UiGraphSketch.nodeOf(graph, UiGraphSketch.id('s')),
      UiGraphSketch.context(graph),
    );

    expect(raw.slice(0, 5)).toEqual([
      '## Вход',
      '',
      '- Старт: «ui/m/a»',
      '',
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
