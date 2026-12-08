import { describe, expect, test } from 'bun:test';
import {
  CHANNEL,
  EXAMPLE_CHANNELS,
  RecordingCode,
} from '../../testing/ui-code.fixture';
import { ExampleUiState, UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiCode } from './ui-code';

const graph = new ExampleUiState().graph();

const codeOf = (
  id: string,
  channels = EXAMPLE_CHANNELS,
): { paths: readonly string[]; code: RecordingCode } => {
  const code = new RecordingCode();
  const paths = new UiCode(channels).of(UiGraphSketch.nodeOf(graph, id), code);
  return { paths, code };
};

describe('UiCode: слоты кода по виду узла', () => {
  test('экран: описание в ui, код модуля, затем представление каждого канала по порядку', () => {
    const { paths, code } = codeOf('exampleUi/todo/taskList');

    expect(code.queries).toEqual([
      {
        place: { layer: 'ui' },
        module: 'todo',
        name: 'taskList',
        suffix: 'screen',
        within: 'todo',
      },
      {
        place: { layer: 'fe-logic' },
        module: 'todo',
        name: 'taskList',
        suffix: 'scode',
      },
      {
        place: { layer: `fe-${CHANNEL.base}` },
        module: 'todo',
        name: 'taskList',
        suffix: 'view',
      },
      {
        place: { layer: `fe-${CHANNEL.over}` },
        module: 'todo',
        name: 'taskList',
        suffix: 'view',
        optional: true,
      },
      {
        place: { layer: `fe-${CHANNEL.site}` },
        module: 'todo',
        name: 'taskList',
        suffix: 'view',
      },
    ]);
    expect(paths).toEqual([
      'ui:taskList.screen',
      'fe-logic:taskList.scode',
      `fe-${CHANNEL.base}:taskList.view`,
      `fe-${CHANNEL.over}:taskList.view`,
      `fe-${CHANNEL.site}:taskList.view`,
    ]);
  });

  test('слой без within у кода модуля и представлений: каталог слоя уже содержит модуль', () => {
    const { code } = codeOf('exampleUi/todo/taskList');

    expect(code.queries.slice(1).map((q) => q.within)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test('уведомление: notification, ncode и представления тех же каналов', () => {
    const { code } = codeOf('exampleUi/todo/taskAssigned');

    expect(
      code.queries.map((q) => [
        typeof q.place === 'object' ? q.place.layer : q.place,
        q.suffix,
        q.optional === true,
      ]),
    ).toEqual([
      ['ui', 'notification', false],
      ['fe-logic', 'ncode', false],
      [`fe-${CHANNEL.base}`, 'view', false],
      [`fe-${CHANNEL.over}`, 'view', true],
      [`fe-${CHANNEL.site}`, 'view', false],
    ]);
    expect(code.queries[0]?.within).toBe('todo');
  });

  test('сторис: один запрос story в ui внутри модуля', () => {
    const { code } = codeOf('exampleUi/todo/finishTasks');

    expect(code.queries).toEqual([
      {
        place: { layer: 'ui' },
        module: 'todo',
        name: 'finishTasks',
        suffix: 'story',
        within: 'todo',
      },
    ]);
  });

  test('UI-модуль: ui-module, имя — модуль', () => {
    const { code } = codeOf('exampleUi/todo');

    expect(code.queries).toEqual([
      {
        place: { layer: 'ui' },
        module: 'todo',
        name: 'todo',
        suffix: 'ui-module',
        within: 'todo',
      },
    ]);
  });

  test('вид не из словаря (действие, корень набора): пусто, запросов нет', () => {
    for (const id of ['exampleUi/todo/taskList/create', 'exampleUi']) {
      const { paths, code } = codeOf(id);

      expect(paths).toEqual([]);
      expect(code.queries).toEqual([]);
    }
  });

  test('каналов нет: у экрана только screen и scode', () => {
    const { code } = codeOf('exampleUi/todo/taskList', []);

    expect(code.queries.map((q) => q.suffix)).toEqual(['screen', 'scode']);
  });
});
