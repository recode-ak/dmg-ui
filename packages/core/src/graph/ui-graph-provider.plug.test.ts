import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import { AppGraph, GraphQuery } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import {
  PlugUiSetDef,
  SectionSocketDef,
  TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { PlugShow } from '../manifest/plug-show';
import { UiGraphProvider } from './ui-graph-provider';

// Место и вклад в графе: узлы `socket` и `plug` под своими модулями,
// варианты вклада — узлы `variant` под вкладом (действие варианта живёт в
// наборе, а не в Def экрана места); экран места → место (`hosts`, путь `at`
// в свойствах), вклад → место (`plugs`), чтения вклада (`reads`), вариант →
// UC (`invokes`) и перехваченные коды (`catches`).

const SOCKET = 'plugUi/service/section';
const PLUG = 'plugUi/consumer/tasks';
const SUMMARY = 'plugUi/service/summary';
const COMPLETE_ALL = `${PLUG}/completeAll`;
const CREATE = `${PLUG}/create`;

const graph = new AppGraph({
  def: ExampleAppDef,
  providers: [
    new UiGraphProvider({ set: PlugUiSetDef, apps: [], channels: [] }),
  ],
}).build();
const targets = (from: string, kind: string) =>
  graph.outgoing(from, kind).map((edge) => edge.to);

describe('UiGraphProvider: узлы места и вклада', () => {
  test('место — узел socket под модулем сервиса: договор в свойствах', () => {
    const node = graph.node(SOCKET);

    expect(node?.kind).toBe('socket');
    expect(node?.parent).toBe('plugUi/service');
    expect(node?.label).toBe(SectionSocketDef.label);
    expect(node?.props).toEqual({
      given: toJsonSchema(SectionSocketDef.given),
      take: expect.any(Object),
      texts: [
        {
          name: 'title',
          label: 'Заголовок',
          description: 'Строка.',
          required: true,
        },
        {
          name: 'lines',
          label: 'Строки',
          description: 'Сведения.',
          many: true,
        },
      ],
      variants: 'any',
    });
  });

  test('вклад — узел plug под модулем потребителя: ключ, тексты, data, имена примеров; чтения и варианты — рёбрами и узлами', () => {
    const node = graph.node(PLUG);

    expect(node?.kind).toBe('plug');
    expect(node?.parent).toBe('plugUi/consumer');
    expect(node?.props).toEqual({
      key: 'tasks',
      texts: { title: 'Мои задачи', lines: ['Открытых: {open}'] },
      data: toJsonSchema(TasksPlugDef.data),
      examples: ['two'],
    });
  });

  test('варианты — узлы variant под вкладом, не под экраном места', () => {
    const children = graph
      .children(PLUG)
      .map((child) => [child.id, child.kind]);

    expect(children).toEqual([
      [COMPLETE_ALL, 'variant'],
      [CREATE, 'variant'],
    ]);
    expect(
      graph.children(SUMMARY).map((child) => child.id.split('/').at(-1)),
    ).toEqual(['close']);
  });

  test('свойства варианта: подтверждение и вход, вид, «что будет», done, перехваты с заметками — как в форме варианта', () => {
    expect(graph.node(COMPLETE_ALL)?.props).toEqual({
      confirm: 'Выполнить все?',
      confirmDescription: 'Вернуть нельзя.',
      kind: 'press',
      effect: 'Выполнит задач: {open}',
      done: 'Выполнено задач: {open}',
      catches: [{ error: 'TASK_ALREADY_DONE', note: 'Уже выполнены' }],
    });
    const create = graph.node(CREATE);

    expect(create?.label).toBe('Новая задача');
    expect(create?.props).toEqual({
      input: TasksPlugDef.variants.create.normalize().input,
      kind: 'press',
      effect: 'Создаст задачу',
    });
  });
});

describe('UiGraphProvider: рёбра места и вклада', () => {
  test('экран места → место: hosts, путь at — в свойствах ребра', () => {
    const [edge] = graph.outgoing(SUMMARY, 'hosts');

    expect(edge?.to).toBe(SOCKET);
    expect(edge?.props).toEqual({ at: 'sections' });
  });

  test('вклад → место (plugs) и чтения вклада (reads)', () => {
    expect(targets(PLUG, 'plugs')).toEqual([SOCKET]);
    expect(targets(PLUG, 'reads')).toEqual(['example/todo/listTasks']);
  });

  test('вариант → UC (invokes) и перехваченный код (catches)', () => {
    expect(targets(COMPLETE_ALL, 'invokes')).toEqual([
      'example/todo/completeTasks',
    ]);
    expect(targets(COMPLETE_ALL, 'catches')).toEqual([
      'example/todo/task/TASK_ALREADY_DONE',
    ]);
    expect(targets(CREATE, 'invokes')).toEqual(['example/todo/createTask']);
    expect(targets(CREATE, 'catches')).toEqual([]);
  });

  test('экран без мест — без рёбер hosts', () => {
    expect(
      graph
        .edges()
        .filter((edge) => edge.kind === 'hosts')
        .map((edge) => edge.from),
    ).toEqual([SUMMARY]);
  });
});

describe('UiGraphProvider: место на уведомлении', () => {
  test('уведомление места → место: hosts, путь at — в свойствах ребра', () => {
    const socket = UiScene.socket();
    const scene = new UiScene({
      screens: [],
      notifications: [
        UiScene.notification('caseOpened', {
          data: v.object({ part: v.optional(PlugShow.schema(socket)) }),
          sockets: [{ socket, at: 'part' }],
        }),
      ],
      sockets: [socket],
      entries: {},
    });
    const noticeGraph = new AppGraph({
      def: ExampleAppDef,
      providers: [
        new UiGraphProvider({ set: scene.set, apps: [], channels: [] }),
      ],
    }).build();
    const [edge] = noticeGraph.outgoing('miniUi/todo/caseOpened', 'hosts');

    expect(edge?.to).toBe('miniUi/todo/part');
    expect(edge?.props).toEqual({ at: 'part' });
  });
});

describe('UiGraphProvider: запросы к месту и вкладу', () => {
  const query = new GraphQuery(graph);
  const nodeOf = (id: string) => {
    const found = graph.node(id);
    if (found === undefined) throw new Error(`В графе нет узла «${id}»`);
    return found;
  };

  test('who-calls UC варианта — вариант вклада', () => {
    const invokes = query
      .whoCalls(nodeOf('example/todo/completeTasks'))
      .groups.find((group) => group.edge.kind === 'invokes');

    expect(invokes?.callers.map((node) => node.id)).toEqual([COMPLETE_ALL]);
  });

  test('impact места — вклад (plugs) и экран места (hosts)', () => {
    const found = query
      .impact(nodeOf(SOCKET))
      .dependents.map((row) => [row.node.id, row.edge?.kind]);

    expect(found).toEqual(
      expect.arrayContaining([
        [PLUG, 'plugs'],
        [SUMMARY, 'hosts'],
      ]),
    );
  });

  test('impact UC варианта — вариант, вклад (подъём) и модуль потребителя', () => {
    const found = query
      .impact(nodeOf('example/todo/completeTasks'))
      .dependents.map((row) => row.node.id);

    expect(found).toEqual(
      expect.arrayContaining([COMPLETE_ALL, PLUG, 'plugUi/consumer']),
    );
  });
});
