import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import { ExampleUiSetDef, FinishTasksStoryDef } from 'dmg-ui/example';
import { ExampleStubUiAppDef } from '../../testing/ui-app.fixture';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiIds } from '../address/ui-ids';
import { UiGraphProvider } from './ui-graph-provider';
import { UiGraphReader } from './ui-graph-reader';
import { UiStoryEntries } from './ui-story-entries';

test('UiGraphReader.stories(): startsFrom сторис отдаётся разобранным', () => {
  const graph = new AppGraph({
    def: ExampleAppDef,
    providers: [
      new UiGraphProvider({
        set: ExampleUiSetDef,
        apps: [ExampleStubUiAppDef],
        channels: [],
      }),
    ],
  }).build();
  const ids = new UiIds(ExampleUiSetDef);
  const entries = new UiStoryEntries(
    ExampleUiSetDef,
    [ExampleStubUiAppDef],
    ids,
  );

  const finish = new UiGraphReader(graph)
    .stories()
    .find((story) => story.node.id === ids.story(FinishTasksStoryDef));

  expect(finish?.props.startsFrom).toEqual(entries.of(FinishTasksStoryDef));
  expect(finish?.props.startsFrom).not.toHaveLength(0);
});

describe('UiGraphReader.story и notification: свойства по схеме', () => {
  const built = new ExampleUiState().graph();
  const reader = new UiGraphReader(built);
  const FINISH = 'exampleUi/todo/finishTasks';
  const COMPLETED = 'exampleUi/todo/taskCompleted';

  test('story(id): свойства сторис по схеме, как в узле графа', () => {
    expect(reader.story(FINISH)).toEqual(
      UiGraphSketch.nodeOf(built, FINISH).props as never,
    );
    expect(reader.story(FINISH)?.start).toBe('exampleUi/todo/taskList');
  });

  test('notification(id): свойства уведомления по схеме, как в узле графа', () => {
    expect(reader.notification(COMPLETED)).toEqual(
      UiGraphSketch.nodeOf(built, COMPLETED).props as never,
    );
    expect(reader.notification(COMPLETED)?.recipients.from).toBe('query');
  });

  test('узел другого вида — undefined', () => {
    expect(reader.story(COMPLETED)).toBeUndefined();
    expect(reader.notification(FINISH)).toBeUndefined();
  });

  test('нет узла — undefined', () => {
    expect(reader.story('exampleUi/todo/nope')).toBeUndefined();
    expect(reader.notification('exampleUi/todo/nope')).toBeUndefined();
  });

  test('свойства не по схеме — undefined, без броска', () => {
    const sketch = new UiGraphSketch()
      .node('story', UiGraphSketch.id('bad'), { start: 5 })
      .node('notification', UiGraphSketch.id('worse'), { recipients: 1 });
    const broken = new UiGraphReader(sketch.build());

    expect(broken.story(UiGraphSketch.id('bad'))).toBeUndefined();
    expect(broken.notification(UiGraphSketch.id('worse'))).toBeUndefined();
  });
});
