import { describe, expect, test } from 'bun:test';
import { UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiStoryMoves } from './ui-story-moves';

const STORY = UiGraphSketch.id('s');

const movesOf = (
  sketch: UiGraphSketch,
  reversed = false,
): readonly string[] => {
  const graph = sketch.build(reversed);
  return new UiStoryMoves(UiGraphSketch.context(graph)).lines(STORY);
};

describe('UiStoryMoves: переходы сторис списком', () => {
  test('несколько действий на одну пару — одна строка, подписи уникальные, в порядке id действия', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .screen('b')
      .action('a', 'x', 'Дальше', UiGraphSketch.id('b'))
      .action('a', 'y', 'Вперёд', UiGraphSketch.id('b'))
      .action('a', 'z', 'Дальше', UiGraphSketch.id('b'))
      .story('s', UiGraphSketch.id('a'), ['a', 'b']);

    expect(movesOf(sketch)).toEqual(['- «ui/m/a» → «ui/m/b» (Дальше, Вперёд)']);
  });

  test('петля — строка источника с целью в себя', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .action('a', 'next', 'Ещё', UiGraphSketch.id('a'))
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(movesOf(sketch)).toEqual(['- «ui/m/a» → «ui/m/a» (Ещё)']);
  });

  test('цель не из графа — как есть, без ссылки на узел', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .action('a', 'out', 'Наружу', 'dmg-ui/orphan/x')
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(movesOf(sketch)).toEqual([
      '- «ui/m/a» → «dmg-ui/orphan/x» (Наружу)',
    ]);
  });

  test('две цели одного источника — одна строка через запятую, цели по id', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .screen('b')
      .screen('c')
      .action('a', 'toC', 'К ц', UiGraphSketch.id('c'))
      .action('a', 'toB', 'К б', UiGraphSketch.id('b'))
      .story('s', UiGraphSketch.id('a'), ['a', 'b', 'c']);

    expect(movesOf(sketch)).toEqual([
      '- «ui/m/a» → «ui/m/b» (К б), «ui/m/c» (К ц)',
    ]);
  });

  test('два источника — две строки по id источника, не по порядку объявления', () => {
    const sketch = new UiGraphSketch()
      .screen('c')
      .screen('a')
      .action('c', 'go', 'К а', UiGraphSketch.id('a'))
      .action('a', 'go', 'К ц', UiGraphSketch.id('c'))
      .story('s', UiGraphSketch.id('c'), ['c', 'a']);

    expect(movesOf(sketch)).toEqual([
      '- «ui/m/a» → «ui/m/c» (К ц)',
      '- «ui/m/c» → «ui/m/a» (К а)',
    ]);
  });

  test('нет переходов — пусто', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .screen('b')
      .story('s', UiGraphSketch.id('a'), ['b', 'a']);

    expect(movesOf(sketch)).toEqual([]);
  });

  test('действия экранов вне сторис не входят', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .screen('elsewhere')
      .action('elsewhere', 'go', 'Мимо', UiGraphSketch.id('a'))
      .story('s', UiGraphSketch.id('a'), ['a']);

    expect(movesOf(sketch)).toEqual([]);
  });

  test('обратный порядок узлов и рёбер — те же строки', () => {
    const sketch = new UiGraphSketch()
      .screen('a')
      .screen('b')
      .action('a', 'x', 'Дальше', UiGraphSketch.id('b'))
      .action('a', 'y', 'Вперёд', UiGraphSketch.id('b'))
      .action('b', 'back', 'Назад', UiGraphSketch.id('a'))
      .action('b', 'out', 'Наружу', 'dmg-ui/orphan/x')
      .story('s', UiGraphSketch.id('a'), ['b', 'a']);

    expect(movesOf(sketch, true)).toEqual(movesOf(sketch));
    expect(movesOf(sketch)).toHaveLength(2);
  });
});
