import { describe, expect, test } from 'bun:test';
import type { Graph } from 'dmg-core/graph';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiStoryDiagram } from './ui-story-diagram';

// Строки диаграммы Mermaid без ограды блока: первая — `flowchart LR`, затем
// точка входа, узлы, рёбра. Узел сторис — `n["…"]`, внешний — `n(["…"])`.
const linesOf = (graph: Graph, story: string): readonly string[] =>
  new UiStoryDiagram(graph).lines(story);

const SKETCH_STORY = UiGraphSketch.id('s');
const n = (name: string) => `n_ui_2fm_2f${name}`;

describe('UiStoryDiagram на учебном наборе: полный текст', () => {
  const built = new ExampleUiState().graph();

  test('две связанные экраном сторис: узлы и рёбра по порядку id', () => {
    expect(linesOf(built, 'exampleUi/todo/finishTasks')).toEqual([
      'flowchart LR',
      '  start(("Старт")) --> n_exampleUi_2ftodo_2ftaskList',
      '  n_exampleUi_2ftodo_2ftaskCard["Задача"]',
      '  n_exampleUi_2ftodo_2ftaskList["Мои задачи"]',
      '  n_exampleUi_2ftodo_2ftaskCard -->|"К списку"| n_exampleUi_2ftodo_2ftaskList',
      '  n_exampleUi_2ftodo_2ftaskList -->|"Открыть задачу"| n_exampleUi_2ftodo_2ftaskCard',
    ]);
  });

  test('переход на экран вне сторис — внешний узел-стадион после экранов сторис', () => {
    expect(linesOf(built, 'exampleUi/users/viewUser')).toEqual([
      'flowchart LR',
      '  start(("Старт")) --> n_exampleUi_2fusers_2fuserCard',
      '  n_exampleUi_2fusers_2fuserCard["Пользователь"]',
      '  n_exampleUi_2ftodo_2ftaskList(["Мои задачи"])',
      '  n_exampleUi_2fusers_2fuserCard -->|"К моим задачам"| n_exampleUi_2ftodo_2ftaskList',
    ]);
  });

  test('повторный прогон даёт тот же текст побайтно', () => {
    const story = 'exampleUi/todo/followAssigned';

    expect(linesOf(built, story).join('\n')).toBe(
      linesOf(built, story).join('\n'),
    );
  });

  test('порядок вклада узлов и рёбер в граф на текст не влияет', () => {
    const story = 'exampleUi/todo/followAssigned';

    expect(linesOf(new ExampleUiState(true).graph(), story)).toEqual(
      linesOf(built, story),
    );
  });
});

describe('UiStoryDiagram на вручную собранном графе', () => {
  test('несколько действий на одну пару — одно ребро, подписи через запятую, уникальные, в порядке id действия', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'А')
      .screen('b', 'Б')
      .action('a', 'x', 'Дальше', UiGraphSketch.id('b'))
      .action('a', 'y', 'Вперёд', UiGraphSketch.id('b'))
      .action('a', 'z', 'Дальше', UiGraphSketch.id('b'))
      .story('s', UiGraphSketch.id('a'), ['a', 'b']);

    expect(linesOf(sketch.build(), SKETCH_STORY)).toEqual([
      'flowchart LR',
      `  start(("Старт")) --> ${n('a')}`,
      `  ${n('a')}["А"]`,
      `  ${n('b')}["Б"]`,
      `  ${n('a')} -->|"Дальше, Вперёд"| ${n('b')}`,
    ]);
  });

  test('петля — ребро узла в себя', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'А')
      .action('a', 'next', 'Ещё', UiGraphSketch.id('a'))
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(linesOf(sketch.build(), SKETCH_STORY)).toContain(
      `  ${n('a')} -->|"Ещё"| ${n('a')}`,
    );
  });

  test('старт вне экранов сторис — отдельный внешний узел', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'А')
      .screen('elsewhere', 'Где-то')
      .story('s', UiGraphSketch.id('elsewhere'), ['a']);

    expect(linesOf(sketch.build(), SKETCH_STORY)).toEqual([
      'flowchart LR',
      `  start(("Старт")) --> ${n('elsewhere')}`,
      `  ${n('a')}["А"]`,
      `  ${n('elsewhere')}(["Где-то"])`,
    ]);
  });

  test('цель не из графа — подпись равна id, узел внешний', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'А')
      .action('a', 'out', 'Наружу', 'dmg-ui/orphan/x')
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(linesOf(sketch.build(), SKETCH_STORY)).toEqual([
      'flowchart LR',
      `  start(("Старт")) --> ${n('a')}`,
      `  ${n('a')}["А"]`,
      '  n_dmg_2dui_2forphan_2fx(["dmg-ui/orphan/x"])',
      `  ${n('a')} -->|"Наружу"| n_dmg_2dui_2forphan_2fx`,
    ]);
  });

  test('сторис без переходов — только старт и узлы', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'А')
      .screen('b', 'Б')
      .story('s', UiGraphSketch.id('a'), ['b', 'a']);

    expect(linesOf(sketch.build(), SKETCH_STORY)).toEqual([
      'flowchart LR',
      `  start(("Старт")) --> ${n('a')}`,
      `  ${n('a')}["А"]`,
      `  ${n('b')}["Б"]`,
    ]);
  });

  test('подписи узлов и рёбер экранируются', () => {
    const sketch = new UiGraphSketch()
      .screen('a', 'Вход "A" <1>')
      .screen('b', 'Б')
      .action('a', 'go', 'Далее | #2', UiGraphSketch.id('b'))
      .story('s', UiGraphSketch.id('a'), ['a', 'b']);

    const lines = linesOf(sketch.build(), SKETCH_STORY);

    expect(lines).toContain(`  ${n('a')}["Вход #quot;A#quot; #lt;1#gt;"]`);
    expect(lines).toContain(`  ${n('a')} -->|"Далее #124; #35;2"| ${n('b')}`);
  });

  test('порядок узлов и рёбер на входе графа на текст не влияет', () => {
    const sketch = new UiGraphSketch()
      .screen('c', 'Ц')
      .screen('a', 'А')
      .screen('b', 'Б')
      .action('c', 'go', 'К а', UiGraphSketch.id('a'))
      .action('a', 'go', 'К б', UiGraphSketch.id('b'))
      .action('b', 'go', 'К ц', UiGraphSketch.id('c'))
      .story('s', UiGraphSketch.id('c'), ['c', 'a', 'b']);

    expect(linesOf(sketch.build(true), SKETCH_STORY)).toEqual(
      linesOf(sketch.build(), SKETCH_STORY),
    );
    expect(linesOf(sketch.build(), SKETCH_STORY).slice(2, 5)).toEqual([
      `  ${n('a')}["А"]`,
      `  ${n('b')}["Б"]`,
      `  ${n('c')}["Ц"]`,
    ]);
  });
});
