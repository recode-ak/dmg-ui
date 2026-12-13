import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import { ExampleUiSetDef, FinishTasksStoryDef } from 'dmg-ui/example';
import { ExampleStubUiAppDef } from '../../testing/ui-app.fixture';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { PlugUiSetDef } from '../../testing/ui-plug.fixture';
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

describe('UiGraphReader: места и вклады', () => {
  const reader = new UiGraphReader(
    new AppGraph({
      def: ExampleAppDef,
      providers: [
        new UiGraphProvider({ set: PlugUiSetDef, apps: [], channels: [] }),
      ],
    }).build(),
  );
  const SOCKET = 'plugUi/service/section';
  const PLUG = 'plugUi/consumer/tasks';
  const SUMMARY = 'plugUi/service/summary';

  test('sockets() и plugs(): узлы со свойствами по схеме', () => {
    expect(reader.sockets().map(({ node }) => node.id)).toEqual([SOCKET]);
    expect(reader.sockets()[0]?.props.variants).toBe('any');
    expect(reader.plugs().map(({ node }) => node.id)).toEqual([PLUG]);
    expect(reader.plugs()[0]?.props.key).toBe('tasks');
  });

  test('socketOf: место вклада; hostsOf: экраны места', () => {
    expect(reader.socketOf(PLUG)).toBe(SOCKET);
    expect(reader.hostsOf(SOCKET)).toEqual([SUMMARY]);
  });

  test('variantsOf: варианты вклада — узлы variant под ним; actions() — действия экранов и варианты', () => {
    expect(reader.actions().map(({ node }) => node.id)).toEqual([
      `${PLUG}/completeAll`,
      `${PLUG}/create`,
      `${SUMMARY}/close`,
    ]);
    expect(
      reader.variantsOf(PLUG).map(({ node, props }) => [node.id, props.kind]),
    ).toEqual([
      [`${PLUG}/completeAll`, 'press'],
      [`${PLUG}/create`, 'press'],
    ]);
  });

  test('plugsOf экрана: вклады его мест; ucsOf — ещё чтения вкладов и UC вариантов', () => {
    expect(reader.plugsOf(SUMMARY)).toEqual([PLUG]);
    expect(reader.ucsOf(SUMMARY)).toEqual([
      'example/todo/listTasks',
      'example/todo/completeTasks',
      'example/todo/createTask',
    ]);
  });
});
