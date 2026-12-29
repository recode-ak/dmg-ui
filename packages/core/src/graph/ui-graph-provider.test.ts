import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AnyErrorDef, toJsonSchema } from 'dmg-core';
import { AppGraph, DomainIds, GraphError } from 'dmg-core/graph';
import {
  ExampleAppDef,
  GetTaskUcDef,
  TaskErrors,
  TaskEvents,
  TaskPolicy,
  TaskRules,
} from 'dmg-core/testing/example';
import { ScreenProvider } from 'dmg-core/testing/example/screen/screen-provider';
import { TasksScreenDef } from 'dmg-core/testing/example/screen/tasks.screen';
import {
  ExampleUiSetDef,
  LIST_START,
  PlanTasksStoryDef,
  StartWorkStoryDef,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import {
  ExampleMenuStubUiAppDef,
  ExampleMenuTrimmedStubUiAppDef,
  ExampleStubUiAppDef,
} from '../../testing/ui-app.fixture';
import { ArchReport, UiScene } from '../../testing/ui-arch';
import { EXAMPLE_CHANNELS, RecordingCode } from '../../testing/ui-code.fixture';
import { UiGraphSketch } from '../../testing/ui-docs.fixture';
import { UiIds } from '../address/ui-ids';
import { type AnyScreenDef, ScreenDef } from '../manifest/screen-def';
import { StoryTree } from '../manifest/story-tree';
import type { StoryBranch } from '../manifest/story-tree.types';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import { UiGraphProvider } from './ui-graph-provider';
import { UiGraphReader } from './ui-graph-reader';
import { UI_VERSION } from './ui-kinds';
import { UiStoryEntries } from './ui-story-entries';

const provider = () =>
  new UiGraphProvider({
    set: ExampleUiSetDef,
    apps: [ExampleStubUiAppDef],
    channels: [],
  });
const appGraph = () =>
  new AppGraph({ def: ExampleAppDef, providers: [provider()] });
const graph = appGraph().build();
const own = graph.nodes().filter((node) => node.provider === 'dmg-ui');
const ownEdges = graph.edges().filter((edge) => edge.provider === 'dmg-ui');
const SCREEN = 'exampleUi/todo/taskList';
const CARD = 'exampleUi/todo/taskCard';
const ASSIGNED = 'exampleUi/todo/assignedTasks';
const COMPLETED = 'exampleUi/todo/taskCompleted';
const MENU = 'exampleUi/todo/mainMenu';

const pairs = (kind: string) =>
  ownEdges
    .filter((edge) => edge.kind === kind)
    .map((edge) => `${edge.from} -> ${edge.to}`);

/** id Def набора по шаблону `<набор>/<модуль>/<имя>` — из Def, не из `UiIds`. */
const SET_IDS = new Map<object, string>(
  ExampleUiSetDef.modules.flatMap((module) =>
    [
      ...module.screens,
      ...module.stories,
      ...(module.notifications ?? []),
      ...module.sockets,
      ...module.plugs,
    ].map((def): [object, string] => [
      def,
      `${ExampleUiSetDef.name}/${module.name}/${def.name}`,
    ]),
  ),
);
const idOf = (def: object): string => {
  const id = SET_IDS.get(def);
  if (id === undefined) throw new Error('Def вне учебного набора');
  return id;
};
const SET_STORIES = ExampleUiSetDef.modules.flatMap((module) => module.stories);
const APP = ExampleStubUiAppDef.name;

/** Узлы набора и приложения по Def: «вид id». */
const expectedNodes = (): string[] => [
  `uiApp ${APP}`,
  `uiSet ${ExampleUiSetDef.name}`,
  ...ExampleUiSetDef.modules.flatMap((module) => [
    `uiModule ${ExampleUiSetDef.name}/${module.name}`,
    ...module.screens.flatMap((screen) => [
      `screen ${idOf(screen)}`,
      ...Object.keys(screen.actions).map(
        (action) => `action ${idOf(screen)}/${action}`,
      ),
    ]),
    ...module.stories.map((story) => `story ${idOf(story)}`),
    ...(module.notifications ?? []).flatMap((notification) => [
      `notification ${idOf(notification)}`,
      ...Object.keys(notification.actions).map(
        (action) => `notificationAction ${idOf(notification)}/${action}`,
      ),
    ]),
    ...module.sockets.map((socket) => `socket ${idOf(socket)}`),
    ...module.plugs.flatMap((plug) => [
      `plug ${idOf(plug)}`,
      ...Object.keys(plug.variants).map(
        (variant) => `variant ${idOf(plug)}/${variant}`,
      ),
    ]),
  ]),
];

const props = (id: string) => graph.node(id)?.props;
const edgeProps = (kind: string, from: string, to: string) =>
  ownEdges.find((e) => e.kind === kind && e.from === from && e.to === to)
    ?.props;

describe('UiGraphProvider: узлы', () => {
  // Порядок узлов — канонический порядок `Graph` dmg-core (`GraphId.compare`),
  // здесь сверяется только состав.
  test('узлы поставщика — набор, его модули, экраны с действиями, сторис, уведомления, места, вклады с вариантами и приложение UI; вид — по Def', () => {
    const nodes = own.map((node) => `${node.kind} ${node.id}`);

    expect(nodes.toSorted()).toEqual(expectedNodes().toSorted());
    expect(nodes).toContain(`action ${SCREEN}/create`);
    expect(nodes).toContain('screen exampleUi/users/userCard');
  });

  test('родитель выводится из id, поставщик — dmg-ui', () => {
    expect(graph.node(CARD)).toMatchObject({
      kind: 'screen',
      parent: 'exampleUi/todo',
      provider: 'dmg-ui',
    });
    expect(graph.node(`${CARD}/back`)).toMatchObject({
      kind: 'action',
      parent: CARD,
      provider: 'dmg-ui',
    });
    expect(graph.node('exampleUi/todo')?.parent).toBe('exampleUi');
  });

  test('три независимых корня: домен, набор UI, приложение UI', () => {
    expect(graph.roots().map((node) => node.id)).toEqual([
      'example',
      'exampleStub',
      'exampleUi',
    ]);
  });

  test('подписи и видимость узла — из Def; у действия — из действия', () => {
    expect(graph.node(SCREEN)).toMatchObject({
      label: TaskListScreenDef.label,
      description: TaskListScreenDef.description,
      visible: false,
    });
    expect(graph.node(`${SCREEN}/create`)).toMatchObject({
      label: 'Создать задачу',
      description: 'Новая задача в списке.',
      visible: true,
    });
    expect(graph.node(`${SCREEN}/open`)?.visible).toBe(false);
  });

  test('виды поставщика в документе: узлы и рёбра — точный список рёбер без вида показа', () => {
    const info = graph.providers.find((p) => p.name === 'dmg-ui');

    expect(info?.nodeKinds.map((k) => k.kind)).toEqual([
      'action',
      'notification',
      'notificationAction',
      'plug',
      'screen',
      'socket',
      'story',
      'uiApp',
      'uiModule',
      'uiSet',
      'variant',
    ]);
    expect(info?.edgeKinds.map((k) => k.kind)).toEqual([
      'catches',
      'entry',
      'hosts',
      'includes',
      'invokes',
      'leads',
      'leadsTo',
      'links',
      'notifiedBy',
      'omits',
      'plugs',
      'reads',
      'recipients',
      'redirects',
      'refreshedBy',
      'requires',
    ]);
  });
});

describe('UiGraphProvider: действие уведомления', () => {
  const NOTICE_ACTION = 'exampleUi/todo/taskAssigned/complete';

  test('узел notificationAction под уведомлением: подписи и props { input, reply }, ребро invokes к UC и catches к ошибке', () => {
    expect(graph.node(NOTICE_ACTION)).toMatchObject({
      kind: 'notificationAction',
      parent: 'exampleUi/todo/taskAssigned',
      provider: 'dmg-ui',
      label: 'Выполнить',
      description: 'Исполнитель отмечает назначенную ему задачу выполненной.',
    });
    expect(props(NOTICE_ACTION)).toEqual({
      input: { taskId: 'taskId' },
      reply: 'Задача «{title}» выполнена.',
    });
    expect(pairs('invokes')).toContain(
      `${NOTICE_ACTION} -> example/todo/completeTask`,
    );
    expect(pairs('catches')).toContain(
      `${NOTICE_ACTION} -> example/todo/task/TASK_ALREADY_DONE`,
    );
    expect(graph.outgoing(NOTICE_ACTION, 'invokes')).toHaveLength(1);
    expect(graph.outgoing(NOTICE_ACTION, 'catches')).toHaveLength(1);
  });
});

describe('UiGraphProvider: действие-ссылка уведомления (D-UI-168)', () => {
  const invite = UiScene.notification('invite', {
    actions: {
      join: {
        label: 'Войти',
        description: 'Приглашение в группу.',
        link: 'group.invite',
      },
    },
  });
  const built = new AppGraph(
    new UiScene({ screens: [], notifications: [invite] }).arch(),
  ).build();
  const JOIN = 'miniUi/todo/invite/join';

  test('узел ссылки под уведомлением: подписи и props { link }, без invokes и catches', () => {
    expect(built.node(JOIN)).toMatchObject({
      kind: 'notificationAction',
      parent: 'miniUi/todo/invite',
      label: 'Войти',
      description: 'Приглашение в группу.',
    });
    expect(built.node(JOIN)?.props).toStrictEqual({ link: 'group.invite' });
    expect(built.outgoing(JOIN, 'invokes')).toEqual([]);
    expect(built.outgoing(JOIN, 'catches')).toEqual([]);
  });

  test('читатель графа: ссылка — вид { link }', () => {
    const reader = new UiGraphReader(built);

    expect(
      reader.notificationActions().map(({ node, props }) => [node.id, props]),
    ).toStrictEqual([[JOIN, { link: 'group.invite' }]]);
  });
});

describe('UiGraphProvider: выход без второй строки (R-61)', () => {
  test('у выхода без описания ключа description в props экрана нет', () => {
    const quit = UiScene.screen('quit', {
      exits: { left: { label: 'Ушёл' } },
    });
    const built = new AppGraph(
      new UiScene({
        screens: [quit],
        stories: [UiScene.story('leave', [quit])],
      }).arch(),
    ).build();
    const props = built.node('miniUi/todo/quit')?.props as
      | { exits: readonly object[] }
      | undefined;

    expect(props?.exits).toEqual([{ name: 'left', label: 'Ушёл' }]);
  });
});

describe('UiGraphProvider: цель исхода по данным выхода', () => {
  const card = UiScene.screen('card', {
    params: v.strictObject({ id: v.string() }),
  });
  const form = UiScene.exiting('form', {
    exits: {
      done: {
        label: 'Готово',
        description: 'Дело создано.',
        data: v.object({ id: v.string() }),
      },
    },
  });
  const story = UiScene.story('make', [form], {
    outcomes: { done: UiScene.outcome(form, card.atExit({ id: 'id' })) },
  });
  const view = UiScene.story('view', [card]);
  const built = new AppGraph(
    new UiScene({ screens: [form, card], stories: [story, view] }).arch(),
  ).build();

  test('свойство after — id экрана и пути параметров', () => {
    const props = built.node('miniUi/todo/make')?.props as
      | { outcomes: { after: unknown }[] }
      | undefined;

    expect(props?.outcomes.map((o) => o.after)).toEqual([
      { screen: 'miniUi/todo/card', from: { id: 'id' } },
    ]);
  });

  test('ребро redirects — сторис → экран цели, как у адреса', () => {
    expect(
      built.outgoing('miniUi/todo/make', 'redirects').map((e) => e.to),
    ).toEqual(['miniUi/todo/card']);
  });
});

describe('UiGraphProvider: действие-ссылка экрана (D-UI-168)', () => {
  const card = UiScene.screen('card', {
    data: v.object({
      group: v.object({ invite: v.pipe(v.string(), v.description('Адрес')) }),
    }),
    actions: {
      join: {
        label: 'Войти',
        description: 'Приглашение в группу.',
        link: 'group.invite',
      },
      done: { label: 'Готово', description: 'Закончить просмотр.' },
    },
  });
  const built = new AppGraph(new UiScene({ screens: [card] }).arch()).build();
  const JOIN = 'miniUi/todo/card/join';

  test('узел ссылки под экраном: подписи и props { link }, рёбер нет', () => {
    expect(built.node(JOIN)).toMatchObject({
      kind: 'action',
      parent: 'miniUi/todo/card',
      label: 'Войти',
      description: 'Приглашение в группу.',
    });
    expect(built.node(JOIN)?.props).toStrictEqual({ link: 'group.invite' });
    expect(built.outgoing(JOIN)).toEqual([]);
  });

  test('действие без ссылки — без ключа link', () => {
    expect(built.node('miniUi/todo/card/done')?.props).toStrictEqual({});
  });

  test('читатель графа: у ссылки — props { link }', () => {
    const reader = new UiGraphReader(built);

    expect(
      reader.actions().map(({ node, props }) => [node.id, props]),
    ).toStrictEqual([
      ['miniUi/todo/card/done', {}],
      [JOIN, { link: 'group.invite' }],
    ]);
  });
});

describe('UiGraphProvider: действие вместо возврата по пути', () => {
  const card = UiScene.screen('card', {
    actions: {
      toList: {
        label: 'К списку',
        description: 'Возвращает к списку.',
        back: true,
      },
      done: { label: 'Готово', description: 'Закончить просмотр.' },
    },
  });
  const built = new AppGraph(new UiScene({ screens: [card] }).arch()).build();

  test('помеченное действие — props { back: true }; прочее — без ключа back', () => {
    const reader = new UiGraphReader(built);

    expect(
      reader.actions().map(({ node, props }) => [node.id, props]),
    ).toStrictEqual([
      ['miniUi/todo/card/done', {}],
      ['miniUi/todo/card/toList', { back: true }],
    ]);
  });
});

describe('UiGraphProvider: свойства узлов', () => {
  test('экран taskList: схемы, основное действие, локальные, выходы, заметки, примеры', () => {
    expect(props(SCREEN)).toEqual({
      hint: TaskListScreenDef.hint,
      params: toJsonSchema(TaskListScreenDef.params),
      state: toJsonSchema(TaskListScreenDef.state),
      data: toJsonSchema(TaskListScreenDef.data),
      primary: 'create',
      locals: [
        {
          name: 'toggle',
          label: 'Отметить задачу',
          description: 'Добавляет задачу в выбор или убирает из него.',
          input: toJsonSchema(TaskListScreenDef.locals.toggle.input),
        },
      ],
      exits: [
        {
          name: 'created',
          label: 'Задача создана',
          description: 'Создание задачи завершило сторис.',
          data: toJsonSchema(TaskListScreenDef.exits.created.data!),
        },
        {
          name: 'closed',
          label: 'Список закрыт',
          description: 'Пользователь закрыл список.',
        },
      ],
      notes: [
        {
          name: 'completed',
          label: 'Выполнено задач: {count}.',
          description: 'Выбранные задачи выполнены, список остаётся на месте.',
          data: toJsonSchema(TaskListScreenDef.notes.completed.data!),
        },
        {
          name: 'alreadyDone',
          label: 'Часть выбранных задач уже выполнена — список обновлён.',
          description:
            'Выбранную задачу выполнили раньше: список перечитан, выбор можно повторить.',
        },
      ],
      examples: ['empty', 'full'],
    });
  });

  test('порядок ключей props экрана фиксирован', () => {
    expect(Object.keys(props(SCREEN) ?? {})).toEqual([
      'hint',
      'params',
      'state',
      'data',
      'primary',
      'locals',
      'exits',
      'notes',
      'examples',
    ]);
  });

  test('экран без состояния и основного действия — без ключей state и primary', () => {
    const card = props(CARD);

    expect(card).toEqual({
      params: toJsonSchema(TaskCardScreenDef.params),
      data: toJsonSchema(TaskCardScreenDef.data),
      locals: [],
      exits: [],
      examples: ['open', 'done'],
    });
    expect(card).not.toHaveProperty('state');
    expect(card).not.toHaveProperty('primary');
  });

  test('действие: вход и подтверждение, у перехода без входа — пустые props', () => {
    expect(props(`${SCREEN}/create`)).toEqual({
      input: toJsonSchema(TaskListScreenDef.actions.create.input!),
    });
    expect(props(`${SCREEN}/completeSelected`)).toEqual({
      confirm: 'Выполнить выбранные задачи?',
      confirmDescription: 'Выполненную задачу нельзя вернуть в работу.',
    });
    expect(props(`${SCREEN}/next`)).toEqual({});
  });

  test('действие строки: row — в props узла рядом со схемой входа', () => {
    expect(props(`${SCREEN}/open`)).toEqual({
      input: toJsonSchema(TaskListScreenDef.actions.open.input!),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
    });
  });

  test('сторис: вызывающие, цель, старт, исходы с { screen, exit } и входы', () => {
    expect(props('exampleUi/todo/planTasks')).toEqual({
      callers: ['user'],
      goal: 'чтобы не забыть дела',
      start: SCREEN,
      outcomes: [
        {
          name: 'created',
          label: 'Задача добавлена',
          description: 'В списке появилась новая задача.',
          exits: [{ screen: SCREEN, exit: 'created' }],
          after: { screen: SCREEN, params: LIST_START.params },
        },
        {
          name: 'closed',
          label: 'Список закрыт',
          description: 'Пользователь закрыл список, не добавив задачу.',
          exits: [{ screen: SCREEN, exit: 'closed' }],
          after: 'back',
        },
      ],
      startsFrom: new UiStoryEntries(
        ExampleUiSetDef,
        [ExampleStubUiAppDef],
        new UiIds(ExampleUiSetDef),
      ).of(PlanTasksStoryDef),
    });
  });

  test('сторис: цель исхода — back по умолчанию, home у меню, адрес — экран и параметры', () => {
    const thens = (id: string) =>
      (props(id) as { outcomes: { after: unknown }[] }).outcomes.map(
        (outcome) => outcome.after,
      );

    expect(thens('exampleUi/todo/startWork')).toEqual(['home']);
    expect(thens('exampleUi/todo/finishTasks')).toEqual([
      { screen: SCREEN, params: LIST_START.params },
      'back',
    ]);
    expect(thens('exampleUi/users/viewUser')).toEqual(['back']);
  });

  test('приложение UI: набор, канал и входы с адресом экрана', () => {
    expect(props('exampleStub')).toEqual({
      set: 'exampleUi',
      channel: 'dmg-ui-stub',
      roots: [
        'exampleUi/todo/planTasks',
        'exampleUi/todo/finishTasks',
        'exampleUi/todo/followAssigned',
      ],
      entries: [
        {
          name: 'start',
          label: 'Мои задачи',
          description: 'Список своих задач с начала.',
          screen: SCREEN,
          params: LIST_START.params,
        },
        {
          name: 'assigned',
          label: 'Назначенные мне',
          description: 'Задачи, которые поручили вызывающему.',
          screen: ASSIGNED,
          params: {},
        },
      ],
    });
  });

  test('P-01 модуль — props.section: todo и profile — разделы, users — вспомогательный', () => {
    expect(props('exampleUi/todo')).toEqual({ section: true });
    expect(props('exampleUi/profile')).toEqual({ section: true });
    expect(props('exampleUi/users')).toEqual({ section: false });
  });

  test('набор — доменное приложение, уведомление — получатели, свои подписи ссылок и заметки', () => {
    expect(props('exampleUi')).toEqual({ app: 'example' });
    const { completed } = TaskAssignedNotificationDef.notes;
    expect(props('exampleUi/todo/taskAssigned')).toEqual({
      recipients: { from: 'payload', fields: ['assigneeId'] },
      audience: ['Исполнителю'],
      data: toJsonSchema(TaskAssignedNotificationDef.data),
      examples: ['sample'],
      notes: [
        {
          name: 'completed',
          label: completed.label,
          description: completed.description,
          data: toJsonSchema(completed.data!),
        },
      ],
    });
    expect(props(COMPLETED)).toEqual({
      recipients: {
        from: 'query',
        input: { taskId: 'taskId' },
        fields: ['assigneeId'],
      },
      audience: ['Исполнителю'],
      data: toJsonSchema(TaskCompletedNotificationDef.data),
      examples: ['sample'],
      linkLabels: { 'exampleUi/todo/assignedTasks': '📋 Остальные мои задачи' },
    });
  });
});

describe('UiGraphProvider: подсказки в графе', () => {
  type InputProps = {
    input: {
      properties: Record<string, Record<string, unknown>>;
    };
  };
  const inputOf = (id: string) => (props(id) as unknown as InputProps).input;

  test('props.hint у сторис, экрана и действия — из Def', () => {
    expect(props('exampleUi/todo/startWork')?.hint).toBe(
      StartWorkStoryDef.hint!,
    );
    expect(props(SCREEN)?.hint).toBe(TaskListScreenDef.hint!);
    expect(props(`${SCREEN}/jumpTo`)?.hint).toBe(
      TaskListScreenDef.actions.jumpTo.hint!,
    );
    expect(StartWorkStoryDef.hint).toBeString();
  });

  test('props.hint у локального действия экрана — в записи locals', () => {
    const hinted = ScreenDef.define({
      name: 'hinted',
      label: 'С подсказками',
      description: 'Экран с локальным действием с подсказкой.',
      reads: [],
      data: v.object({}),
      state: v.strictObject({}),
      locals: {
        pick: {
          label: 'Выбрать',
          description: 'Локальное.',
          hint: 'Подсказка локального',
        },
        drop: { label: 'Сбросить', description: 'Без подсказки.' },
      },
    });
    const scene = new UiScene({ screens: [hinted] });
    const built = new AppGraph({
      def: ExampleAppDef,
      providers: [
        new UiGraphProvider({
          set: scene.set,
          apps: [scene.app],
          channels: [],
        }),
      ],
    }).build();

    const locals = built.node('miniUi/todo/hinted')?.props.locals as {
      name: string;
      hint?: string;
    }[];

    expect(locals.find((l) => l.name === 'pick')?.hint).toBe(
      'Подсказка локального',
    );
    expect(locals.find((l) => l.name === 'drop')).not.toHaveProperty('hint');
  });

  test('без подсказки в Def — в props нет ключа hint', () => {
    expect(props(CARD)).not.toHaveProperty('hint');
    expect(props(`${SCREEN}/next`)).not.toHaveProperty('hint');
    expect(props('exampleUi/todo/planTasks')).not.toHaveProperty('hint');
  });

  test('props.input.properties.<поле> несёт hint, title и example из схемы поля', () => {
    const title = inputOf(`${SCREEN}/create`).properties.title;

    expect(title).toMatchObject({
      title: 'Название задачи',
      hint: 'Коротко: что нужно сделать',
      examples: ['Купить хлеб'],
      minLength: 1,
    });
  });

  test('jumpTo: title, hint, minimum и maximum поля part в props входа', () => {
    expect(inputOf(`${SCREEN}/jumpTo`).properties.part).toMatchObject({
      type: 'integer',
      title: 'Часть',
      hint: 'Номер части списка, с первой',
      minimum: 1,
      maximum: 99,
      examples: [2],
    });
  });

  test('поле без подсказки — в схеме входа нет ключа hint', () => {
    expect(inputOf(`${SCREEN}/open`).properties.taskId).not.toHaveProperty(
      'hint',
    );
  });
});

describe('UiGraphProvider: рёбра', () => {
  test('includes: приложение → сторис и уведомление, сторис → экран — по Def набора и приложения', () => {
    const expected = [
      ...ExampleStubUiAppDef.stories.map((story) => `${APP} -> ${idOf(story)}`),
      ...(ExampleStubUiAppDef.notifications ?? []).map(
        (notification) => `${APP} -> ${idOf(notification)}`,
      ),
      ...SET_STORIES.flatMap((story) =>
        story.screens.map((screen) => `${idOf(story)} -> ${idOf(screen)}`),
      ),
    ];

    expect(pairs('includes').toSorted()).toEqual(expected.toSorted());
    expect(pairs('includes')).toContain(
      'exampleUi/users/viewUser -> exampleUi/users/userCard',
    );
  });

  test('leads, requires и omits — связи сторис по Def, правило домена, отрезанная сторис', () => {
    const leads = SET_STORIES.flatMap((story) =>
      story.leads().map((target) => `${idOf(story)} -> ${idOf(target)}`),
    );

    expect(pairs('leads').toSorted()).toEqual(leads.toSorted());
    expect(pairs('leads')).toContain(
      'exampleUi/todo/followAssigned -> exampleUi/users/viewUser',
    );
    expect(pairs('requires')).toEqual(
      expect.arrayContaining([
        'exampleUi/todo/planTasks -> example/todo/task/withinOpenLimit',
      ]),
    );
    expect(pairs('omits')).toEqual([`${APP} -> exampleUi/users/viewUser`]);
  });

  test('redirects — сторис → экран цели-адреса; цели back и home ребра не дают', () => {
    expect(pairs('redirects')).toEqual(
      expect.arrayContaining([
        `exampleUi/todo/finishTasks -> ${SCREEN}`,
        `exampleUi/todo/planTasks -> ${SCREEN}`,
      ]),
    );
    expect(graph.outgoing('exampleUi/todo/startWork', 'redirects')).toEqual([]);
    expect(graph.outgoing('exampleUi/users/viewUser', 'redirects')).toEqual([]);
  });

  test('entry — приложение → экраны входов, по ребру на экран', () => {
    const screens = Object.values(ExampleStubUiAppDef.entries).map(
      (entry) => `${APP} -> ${idOf(entry.address.screen)}`,
    );

    expect(pairs('entry').toSorted()).toEqual([...new Set(screens)].toSorted());
    expect(pairs('entry')).toContain(`${APP} -> ${ASSIGNED}`);
  });

  test('reads — экран и уведомление → query UC домена, не внешние', () => {
    expect(pairs('reads')).toEqual(
      expect.arrayContaining([
        `${ASSIGNED} -> example/todo/listAssignedTasks`,
        'exampleUi/todo/taskAssigned -> example/todo/listAssignedTasks',
        `${CARD} -> example/todo/listTasks`,
        `${COMPLETED} -> example/todo/listAssignedTasks`,
        `${SCREEN} -> example/todo/listTasks`,
        'exampleUi/users/userCard -> example/users/getUser',
      ]),
    );
    expect(graph.outgoing(MENU, 'reads')).toEqual([]);
    expect(graph.externals()).toEqual([]);
  });

  test('invokes — действие → command UC, только при uc', () => {
    expect(pairs('invokes')).toEqual(
      expect.arrayContaining([
        `${ASSIGNED}/completeSelected -> example/todo/completeTasks`,
        `${CARD}/assign -> example/todo/assignTask`,
        `${CARD}/complete -> example/todo/completeTask`,
        `${SCREEN}/completeSelected -> example/todo/completeTasks`,
        `${SCREEN}/create -> example/todo/createTask`,
      ]),
    );
    expect(graph.outgoing(`${SCREEN}/next`, 'invokes')).toEqual([]);
    expect(graph.outgoing(`${CARD}/back`, 'invokes')).toEqual([]);
  });

  test('leadsTo — действие → экран, переход на свой экран без ребра', () => {
    expect(pairs('leadsTo')).toEqual(
      expect.arrayContaining([
        `${ASSIGNED}/openAssignee -> exampleUi/users/userCard`,
        `${MENU}/assigned -> ${ASSIGNED}`,
        `${MENU}/tasks -> ${SCREEN}`,
        `${CARD}/back -> ${SCREEN}`,
        `${SCREEN}/open -> ${CARD}`,
        `exampleUi/users/userCard/tasks -> ${SCREEN}`,
      ]),
    );
    // Переход на свой экран: действие лежит под экраном цели (`<экран>/<действие>`).
    const selfJumps = ownEdges.filter(
      (edge) => edge.kind === 'leadsTo' && edge.from.startsWith(`${edge.to}/`),
    );
    expect(selfJumps).toEqual([]);
    expect(graph.outgoing(`${SCREEN}/next`, 'leadsTo')).toEqual([]);
  });

  test('notifiedBy, links, recipients и catches — события, экраны, UC и ошибки домена', () => {
    expect(pairs('notifiedBy')).toEqual(
      expect.arrayContaining([
        'exampleUi/todo/taskAssigned -> example/todo/task/assigned',
        `${COMPLETED} -> example/todo/task/completed`,
      ]),
    );
    expect(pairs('links')).toEqual(
      expect.arrayContaining([
        `exampleUi/todo/taskAssigned -> ${ASSIGNED}`,
        `${COMPLETED} -> ${ASSIGNED}`,
      ]),
    );
    expect(pairs('recipients')).toEqual(
      expect.arrayContaining([`${COMPLETED} -> example/todo/getTaskAssignee`]),
    );
    expect(graph.outgoing('exampleUi/todo/taskAssigned', 'recipients')).toEqual(
      [],
    );
    expect(pairs('catches')).toEqual(
      expect.arrayContaining([
        `${SCREEN} -> example/todo/task/TASK_TOO_MANY_OPEN`,
      ]),
    );
  });

  // Запись `any` — в сцене «две записи refresh на одно событие» ниже (в
  // примере её нет).
  test('refreshedBy: запись — params и subject', () => {
    expect(pairs('refreshedBy')).toEqual(
      expect.arrayContaining([
        `${ASSIGNED} -> example/todo/task/assigned`,
        `${ASSIGNED} -> example/todo/task/unassigned`,
        `${CARD} -> example/todo/task/completed`,
        `${SCREEN} -> example/todo/task/completed`,
        `${SCREEN} -> example/todo/task/created`,
      ]),
    );
    expect(
      edgeProps('refreshedBy', CARD, 'example/todo/task/completed'),
    ).toEqual({
      records: [
        { params: { taskId: 'taskId' }, subject: 'ownerId', any: false },
      ],
    });
    expect(
      edgeProps('refreshedBy', ASSIGNED, 'example/todo/task/assigned'),
    ).toEqual({
      records: [{ params: {}, subject: 'assigneeId', any: false }],
    });
  });

  test('refreshedBy: ребро вклада — от узла вклада, ключи — поля given', () => {
    const plug = 'exampleUi/todo/tasksSection';
    expect(pairs('refreshedBy')).toEqual(
      expect.arrayContaining([
        `${plug} -> example/todo/task/completed`,
        `${plug} -> example/todo/task/created`,
      ]),
    );
    expect(edgeProps('refreshedBy', plug, 'example/todo/task/created')).toEqual(
      { records: [{ params: { userId: 'ownerId' }, any: false }] },
    );
  });

  test('две записи refresh на одно событие — одно ребро со списком records', () => {
    const screen = UiScene.screen('a', {
      refresh: [
        { event: TaskEvents.created, subject: 'ownerId' },
        { event: TaskEvents.created, any: true },
      ],
    });
    const scene = new UiScene({ screens: [screen] });
    const built = new AppGraph(scene.arch()).build();
    const edges = built.outgoing('miniUi/todo/a', 'refreshedBy');

    expect(edges).toHaveLength(1);
    expect(edges[0]?.props).toEqual({
      records: [
        { params: {}, subject: 'ownerId', any: false },
        { params: {}, any: true },
      ],
    });
  });

  test('catches с полем — props { field } только у ребра кода с полем', () => {
    const screen = UiScene.screen('a', {
      catches: [
        TaskErrors.ALREADY_DONE,
        { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
      ],
    });
    const scene = new UiScene({ screens: [screen] });
    const built = new AppGraph(scene.arch()).build();
    const edges = built.outgoing('miniUi/todo/a', 'catches');
    const domain = new DomainIds(ExampleAppDef);
    const propsOf = (error: AnyErrorDef) =>
      edges.find((edge) => edge.to === domain.error(error))?.props;

    expect(edges).toHaveLength(2);
    expect(propsOf(TaskErrors.TOO_MANY_OPEN)).toEqual({ field: 'title' });
    expect(propsOf(TaskErrors.ALREADY_DONE)).toEqual({});
  });

  test('catches с form — props { form: true } только у ребра кода на форме', () => {
    const screen = UiScene.screen('a', {
      catches: [
        TaskErrors.ALREADY_DONE,
        { error: TaskErrors.TOO_MANY_OPEN, form: true },
      ],
    });
    const scene = new UiScene({ screens: [screen] });
    const built = new AppGraph(scene.arch()).build();
    const edges = built.outgoing('miniUi/todo/a', 'catches');
    const domain = new DomainIds(ExampleAppDef);
    const propsOf = (error: AnyErrorDef) =>
      edges.find((edge) => edge.to === domain.error(error))?.props;

    expect(propsOf(TaskErrors.TOO_MANY_OPEN)).toEqual({ form: true });
    expect(propsOf(TaskErrors.ALREADY_DONE)).toEqual({});
  });

  test('несколько входов на один экран — одно ребро entry, имена — в props приложения', () => {
    const screen = UiScene.screen('a');
    const scene = new UiScene({
      screens: [screen],
      entries: { one: UiScene.entry(screen), two: UiScene.entry(screen) },
    });
    const built = new AppGraph(scene.arch()).build();

    expect(built.outgoing('miniConsole', 'entry')).toHaveLength(1);
    expect(built.node('miniConsole')?.props).toMatchObject({
      entries: [{ name: 'one' }, { name: 'two' }],
    });
  });
});

describe('UiGraphProvider: получатели из query UC', () => {
  test('recipients — уведомление → query UC получателей, не reads', () => {
    const notification = UiScene.notification('n', {
      recipients: {
        from: 'query',
        uc: GetTaskUcDef,
        input: { taskId: 'taskId' },
        fields: ['ownerId'],
      },
    });
    const scene = new UiScene({ screens: [], notifications: [notification] });
    const built = new AppGraph({
      def: ExampleAppDef,
      providers: [
        new UiGraphProvider({
          set: scene.set,
          apps: [scene.app],
          channels: [],
        }),
      ],
    }).build();
    const targets = (kind: string) =>
      built.outgoing('miniUi/todo/n', kind).map((edge) => edge.to);

    expect(targets('recipients')).toEqual(['example/todo/getTask']);
    expect(targets('reads')).toEqual(['example/todo/listTasks']);
  });
});

describe('UiGraphProvider: заметки действия уведомления', () => {
  test('props.notes узла уведомления — как у экрана; без заметок ключа нет', () => {
    const data = v.object({ next: v.pipe(v.string(), v.description('Кто')) });
    const noted = UiScene.notification('noted', {
      notes: {
        moved: { label: 'Дальше — {next}.', description: 'Сдвиг.', data },
        last: { label: 'Очередь пуста.', description: 'Пусто.' },
      },
    });
    const plain = UiScene.notification('plain');
    const scene = new UiScene({
      screens: [],
      notifications: [noted, plain],
    });
    const built = new AppGraph({
      def: ExampleAppDef,
      providers: [
        new UiGraphProvider({
          set: scene.set,
          apps: [scene.app],
          channels: [],
        }),
      ],
    }).build();

    expect(built.node('miniUi/todo/noted')?.props).toMatchObject({
      notes: [
        {
          name: 'moved',
          label: 'Дальше — {next}.',
          description: 'Сдвиг.',
          data: toJsonSchema(data),
        },
        { name: 'last', label: 'Очередь пуста.', description: 'Пусто.' },
      ],
    });
    expect(built.node('miniUi/todo/plain')?.props).not.toHaveProperty('notes');
    expect(built.node('miniUi/todo/plain')?.props).not.toHaveProperty(
      'audience',
    );
  });
});

describe('UiGraphProvider: действия в графе', () => {
  test('узлы action лежат под своим экраном', () => {
    const actions = graph
      .children(SCREEN)
      .filter((node) => node.kind === 'action');

    expect(actions.map((node) => node.id)).toEqual([
      `${SCREEN}/close`,
      `${SCREEN}/complete`,
      `${SCREEN}/completeSelected`,
      `${SCREEN}/create`,
      `${SCREEN}/jumpTo`,
      `${SCREEN}/next`,
      `${SCREEN}/open`,
      `${SCREEN}/plan`,
      `${SCREEN}/prev`,
    ]);
  });

  test('graph.json содержит все узлы действий графа с подписями и visible', () => {
    const json = appGraph().document(UI_VERSION).toJSON();
    const create = json.nodes.find((n) => n.id === `${SCREEN}/create`);
    const actionIds = (nodes: readonly { kind: string; id: string }[]) =>
      nodes.filter((n) => n.kind === 'action').map((n) => n.id);

    expect(actionIds(json.nodes)).toEqual(actionIds(own));
    expect(create).toMatchObject({
      kind: 'action',
      label: 'Создать задачу',
      description: 'Новая задача в списке.',
      visible: true,
      provider: 'dmg-ui',
    });
  });
});

describe('UiGraphProvider: документ', () => {
  test('два прогона на независимых наборах поставщиков дают одну строку', () => {
    const first = appGraph().document(UI_VERSION).serialize();
    const again = appGraph().document(UI_VERSION).serialize();

    expect(again).toBe(first);
  });

  test('поставщики документа — dmg-core и dmg-ui, образца экрана нет', () => {
    const names = appGraph()
      .document(UI_VERSION)
      .toJSON()
      .providers.map((p) => p.name);

    expect(names).toEqual(['dmg-core', 'dmg-core-process', 'dmg-ui']);
  });

  test('имя поставщика — dmg-ui, версия равна version из package.json', () => {
    const file = join(import.meta.dir, '../../../../package.json');
    const { version } = v.parse(
      v.object({ version: v.string() }),
      JSON.parse(readFileSync(file, 'utf8')),
    );

    expect(provider().name).toBe('dmg-ui');
    expect(provider().version).toBe(version);
    expect(UI_VERSION).toBe(version);
  });

  test('образец ScreenProvider dmg-core несовместим: виды uiApp и screen — duplicate-kind', () => {
    const together = new AppGraph({
      def: ExampleAppDef,
      providers: [
        provider(),
        new ScreenProvider(ExampleAppDef, [TasksScreenDef]),
      ],
    });

    expect(() => together.build()).toThrow(GraphError);
    expect(() => together.build()).toThrow(
      expect.objectContaining({ code: 'duplicate-kind' }),
    );
  });
});

describe('UiGraphProvider: ошибки UiIds в графе', () => {
  const twin = ScreenDef.define({
    name: 'taskList',
    label: 'Двойник',
    description: 'Экран с тем же именем.',
    reads: [],
    data: v.object({}),
  });
  const module = (name: string, screens: AnyScreenDef[]) =>
    UiModuleDef.define({
      name,
      label: 'Задачи',
      description: 'Модуль с экранами.',
      screens,
      stories: [],
    });

  test('повтор id экрана — в arch:check ARC-13 «граф не собран»', () => {
    const set = UiSetDef.define({
      name: 'twins',
      label: 'Повтор',
      description: 'Набор с повтором id экрана.',
      app: ExampleAppDef,
      modules: [module('todo', [TaskListScreenDef, twin])],
    });

    const report = ArchReport.of(UiScene.appOf(set, []));

    expect(report.code).toBe(1);
    expect(report.rule('ARC-13')).toEqual([
      expect.stringContaining('ARC-13: граф приложения example не собран'),
    ]);
  });

  test('экран в двух модулях — в arch:check ARC-13 «граф не собран»', () => {
    const set = UiSetDef.define({
      name: 'shared',
      label: 'Общий экран',
      description: 'Один Def экрана в двух модулях.',
      app: ExampleAppDef,
      modules: [
        module('first', [TaskCardScreenDef]),
        module('second', [TaskCardScreenDef]),
      ],
    });

    const report = ArchReport.of(UiScene.appOf(set, []));

    expect(report.rule('ARC-13')).toEqual([
      expect.stringContaining('граф приложения example не собран'),
    ]);
  });
});

describe('UiGraphProvider: связи, доступ и правила сторис', () => {
  const card = UiScene.screen('card');
  const view = UiScene.story('view', [card]);
  const jump = { actions: { open: UiScene.jump(card) } };
  const [plan, done] = [
    UiScene.screen('planScreen', jump),
    UiScene.screen('doneScreen', jump),
  ];
  const lead = { leads: () => [view] };
  const planStory = UiScene.story('plan', [plan], lead);
  const doneStory = UiScene.story('done', [done], lead);
  const stories = [planStory, doneStory, view];
  const graphOf = (scene: UiScene) => new AppGraph(scene.arch()).build();
  const both = () =>
    graphOf(new UiScene({ screens: [plan, done, card], stories }));
  const ids = (edges: readonly { from: string; to: string }[]) =>
    edges.map((edge) => `${edge.from} -> ${edge.to}`).toSorted();

  test('связь — ребро leads от каждого источника; у сторис из двух мест один узел', () => {
    const built = both();
    const nodes = built.nodes().filter((n) => n.id === 'miniUi/todo/view');

    expect(nodes).toHaveLength(1);
    expect(ids(built.incoming('miniUi/todo/view', 'leads'))).toEqual([
      'miniUi/todo/done -> miniUi/todo/view',
      'miniUi/todo/plan -> miniUi/todo/view',
    ]);
    expect(built.edges().filter((e) => e.kind === 'leads')).toHaveLength(2);
  });

  test('правило сторис — ребро requires к правилу домена, не внешнее', () => {
    const story = UiScene.story('limited', [card], {
      rules: [TaskRules.rules.withinOpenLimit],
    });
    const built = graphOf(new UiScene({ screens: [card], stories: [story] }));

    expect(ids(built.outgoing('miniUi/todo/limited', 'requires'))).toEqual([
      'miniUi/todo/limited -> example/todo/task/withinOpenLimit',
    ]);
    expect(built.externals()).toEqual([]);
  });

  test('access — свойство узла сторис: свёрнутое правило домена', () => {
    const managed = UiScene.story('managed', [card], {
      access: TaskPolicy.rules.canManage,
    });
    const plain = UiScene.story('plain', [card]);
    const built = graphOf(
      new UiScene({ screens: [card], stories: [managed, plain] }),
    );

    expect(built.node('miniUi/todo/managed')?.props).toMatchObject({
      access: TaskPolicy.rules.canManage.normalize(),
    });
    expect(built.node('miniUi/todo/plain')?.props).not.toHaveProperty('access');
  });

  test('приложение без цели связи — ребро omits к ней, переход виден как leadsTo', () => {
    const scene = new UiScene({
      screens: [plan, done, card],
      stories,
      appStories: [planStory],
    });
    const built = graphOf(scene);

    expect(ids(built.outgoing('miniConsole', 'omits'))).toEqual([
      'miniConsole -> miniUi/todo/view',
    ]);
    expect(
      ids(built.outgoing('miniUi/todo/planScreen/open', 'leadsTo')),
    ).toEqual(['miniUi/todo/planScreen/open -> miniUi/todo/card']);
  });

  test('приложение с обеими сторис — рёбер omits нет', () => {
    const scene = new UiScene({
      screens: [plan, done, card],
      stories,
      appStories: [planStory, view],
    });

    expect(graphOf(scene).outgoing('miniConsole', 'omits')).toEqual([]);
  });
});

describe('UiGraphProvider: дерево приложения — roots и согласие с рёбрами', () => {
  const START_WORK = 'exampleUi/todo/startWork';
  const menuGraph = new AppGraph({
    def: ExampleAppDef,
    providers: [
      new UiGraphProvider({
        set: ExampleUiSetDef,
        apps: [ExampleMenuStubUiAppDef, ExampleMenuTrimmedStubUiAppDef],
        channels: [],
      }),
    ],
  }).build();
  const apps = [
    ['exampleMenuStub', ExampleMenuStubUiAppDef],
    ['exampleMenuTrimmedStub', ExampleMenuTrimmedStubUiAppDef],
  ] as const;
  const leadsOf = (g: typeof menuGraph) =>
    new Set(
      g
        .edges()
        .filter((e) => e.kind === 'leads')
        .map((e) => `${e.from} -> ${e.to}`),
    );
  const pairsOf = (branches: readonly StoryBranch[]): string[] =>
    branches.flatMap((b) => [
      ...b.children.map((c) => `${b.id} -> ${c.id}`),
      ...pairsOf(b.children),
    ]);

  test('props.roots приложения с меню — корень startWork', () => {
    expect(menuGraph.node('exampleMenuStub')?.props).toMatchObject({
      roots: [START_WORK],
    });
  });

  test('props.roots урезанного приложения с меню — тоже startWork', () => {
    expect(menuGraph.node('exampleMenuTrimmedStub')?.props).toMatchObject({
      roots: [START_WORK],
    });
  });

  test('props.roots приложения без меню — все три сторис задач в порядке приложения', () => {
    expect(props('exampleStub')).toMatchObject({
      roots: [
        'exampleUi/todo/planTasks',
        'exampleUi/todo/finishTasks',
        'exampleUi/todo/followAssigned',
      ],
    });
  });

  test('приложение без сторис: roots — пустой массив, ключ есть', () => {
    const scene = new UiScene({ screens: [UiScene.screen('a')] });
    const built = new AppGraph(scene.arch()).build();

    expect(built.node('miniConsole')?.props).toHaveProperty('roots', []);
  });

  for (const [id, app] of apps) {
    test(`${id}: roots равны корням дерева`, () => {
      expect(menuGraph.node(id)?.props).toMatchObject({
        roots: StoryTree.of(app)
          .roots()
          .map((b) => b.id),
      });
    });

    test(`${id}: каждая пара «родитель → ребёнок» дерева — ребро leads`, () => {
      const edges = leadsOf(menuGraph);
      const pairs = pairsOf(StoryTree.of(app).roots());

      expect(pairs).not.toEqual([]);
      for (const pair of pairs) expect(edges.has(pair)).toBe(true);
    });

    test(`${id}: каждый omitted дерева — ребро omits от приложения`, () => {
      const omits = menuGraph.outgoing(id, 'omits').map((e) => e.to);

      expect(
        StoryTree.of(app)
          .omitted()
          .map((o) => o.id)
          .toSorted(),
      ).toEqual(omits.toSorted());
    });
  }

  test('урезанный состав отрезает viewUser ребром omits, состав с карточкой пользователя — нет', () => {
    const omits = (app: string) =>
      menuGraph.outgoing(app, 'omits').map((e) => e.to);

    expect(omits('exampleMenuStub')).not.toContain('exampleUi/users/viewUser');
    expect(omits('exampleMenuTrimmedStub')).toContain(
      'exampleUi/users/viewUser',
    );
  });

  test('сцена с циклом: roots графа равны корням дерева', () => {
    const a = UiScene.screen('aScreen');
    const b = UiScene.screen('bScreen');
    const storyB: ReturnType<typeof UiScene.story> = UiScene.story('b', [b], {
      leads: () => [storyA],
    });
    const storyA: ReturnType<typeof UiScene.story> = UiScene.story('a', [a], {
      leads: () => [storyB],
    });
    const scene = new UiScene({
      screens: [a, b],
      stories: [storyA, storyB],
      appStories: [storyB, storyA],
    });
    const built = new AppGraph(scene.arch()).build();

    expect(built.node('miniConsole')?.props).toMatchObject({
      roots: ['miniUi/todo/b'],
    });
  });
});

describe('UiGraphProvider: вид поля читается из JSON Schema', () => {
  const props0 = (g: typeof graph, id: string) => {
    const found = g.node(id);
    if (!found) throw new Error(`нет узла ${id}`);
    return found.props;
  };
  test('число, булево, дата и выбор — type, format и enum схемы входа', () => {
    const input = v.object({
      count: v.pipe(v.number(), v.description('Число')),
      done: v.pipe(v.boolean(), v.description('Признак')),
      day: v.pipe(v.string(), v.isoDate(), v.description('Дата')),
      level: v.pipe(v.picklist(['low', 'high']), v.description('Уровень')),
    });
    const screen = UiScene.screen('a', {
      actions: {
        go: { label: 'Идти', description: 'Ввод.', input },
      },
    });
    const built = new AppGraph(
      new UiScene({ screens: [screen] }).arch(),
    ).build();

    const properties = (
      props0(built, 'miniUi/todo/a/go') as unknown as {
        input: { properties: Record<string, Record<string, unknown>> };
      }
    ).input.properties;

    expect(properties.count).toMatchObject({ type: 'number' });
    expect(properties.done).toMatchObject({ type: 'boolean' });
    expect(properties.day).toMatchObject({ type: 'string', format: 'date' });
    expect(properties.level).toMatchObject({ enum: ['low', 'high'] });
  });
});

describe('UiGraphProvider: имена модулей и каналов против слоёв фронта', () => {
  const module = (name: string, screens: AnyScreenDef[] = []) =>
    UiModuleDef.define({
      name,
      label: `Модуль ${name}`,
      description: 'Модуль для проверки имён слоёв.',
      screens,
      stories: [],
    });
  const setOf = (...modules: ReturnType<typeof module>[]) =>
    UiSetDef.define({
      name: 'named',
      label: 'Имена',
      description: 'Набор для проверки имён модулей.',
      app: ExampleAppDef,
      modules,
    });
  const todo = setOf(module('todo'));
  /** Текст отказа сборки; сборка прошла — пустая строка. */
  const refusal = (build: () => unknown): string => {
    try {
      build();
      return '';
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  test('UI-модуль app — отказ сборки: текст называет модуль и занятый слой fe-app', () => {
    const message = refusal(
      () =>
        new UiGraphProvider({
          set: setOf(module('todo'), module('app')),
          apps: [],
          channels: [],
        }),
    );

    expect(message).toContain('fe-app');
    // Имя модуля — отдельно от имени слоя, в котором оно тоже есть.
    expect(message.replaceAll('fe-app', '')).toContain('app');
  });

  test('UI-модуль dialog-kit при канале dialog — отказ сборки', () => {
    const build = () =>
      new UiGraphProvider({
        set: setOf(module('todo'), module('dialog-kit')),
        apps: [],
        channels: [{ name: 'dialog' }],
      });

    expect(build).toThrow('dialog-kit');
  });

  test('UI-модуль dialog-kit без канала dialog — сборка проходит', () => {
    const build = () =>
      new UiGraphProvider({
        set: setOf(module('todo'), module('dialog-kit')),
        apps: [],
        channels: [{ name: 'site' }],
      });

    expect(build).not.toThrow();
  });

  test('два UI-модуля с одним именем — слой кода без повтора, в arch:check ARC-13 «граф не собран», а не исключение', () => {
    const set = setOf(
      module('todo', [UiScene.screen('first')]),
      module('todo', [UiScene.screen('second')]),
    );
    const layers = new UiGraphProvider({
      set,
      apps: [],
      channels: [],
    }).layers();

    expect(layers.find((l) => l.name === 'fe-logic')?.perModule).toEqual([
      'todo',
    ]);
    expect(ArchReport.of(UiScene.appOf(set, [])).rule('ARC-13')).toEqual([
      expect.stringContaining('граф приложения example не собран'),
    ]);
  });

  test('P-02 сторис shared — отказ сборки: текст называет модуль и папку общих экранов', () => {
    const list = UiScene.screen('list');
    const tasks = UiModuleDef.define({
      name: 'tasks',
      label: 'Модуль tasks',
      description: 'Модуль со сторис зарезервированного имени.',
      screens: [list],
      stories: [UiScene.story('shared', [list])],
    });

    const message = refusal(
      () =>
        new UiGraphProvider({
          set: setOf(module('todo'), tasks),
          apps: [],
          channels: [],
        }),
    );

    expect(message).toBe(
      'набор UI: сторис shared модуля tasks — имя занято папкой общих экранов модуля',
    );
  });

  test('канал app — отказ: имя занято слоем fe-app', () => {
    const message = refusal(
      () =>
        new UiGraphProvider({
          set: todo,
          apps: [],
          channels: [{ name: 'app' }],
        }),
    );

    expect(message).toContain('fe-app');
  });

  test('канал logic — отказ: имя занято слоем fe-logic', () => {
    const message = refusal(
      () =>
        new UiGraphProvider({
          set: todo,
          apps: [],
          channels: [{ name: 'logic' }],
        }),
    );

    expect(message).toContain('fe-logic');
  });

  test('канал объявлен дважды — отказ сборки с именем канала', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [{ name: 'dialog' }, { name: 'dialog' }],
      });

    expect(build).toThrow('dialog');
  });

  test('база канала не объявлена — отказ сборки с именем канала', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [{ name: 'voice', base: 'dialog' }],
      });

    expect(build).toThrow('voice');
  });

  test('база канала — сам канал — отказ сборки', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [{ name: 'dialog', base: 'dialog' }],
      });

    expect(build).toThrow('dialog');
  });

  test('цикл баз каналов — отказ сборки с цепочкой: каналы видели бы друг друга', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [
          { name: 'dialog', base: 'voice' },
          { name: 'voice', base: 'radio' },
          { name: 'radio', base: 'dialog' },
        ],
      });

    expect(build).toThrow('dialog → voice → radio → dialog');
  });

  test('канал-хвост ведёт в цикл без себя — отказ с циклом, не зависание', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [
          { name: 'radio', base: 'dialog' },
          { name: 'dialog', base: 'voice' },
          { name: 'voice', base: 'dialog' },
        ],
      });

    expect(build).toThrow('dialog → voice → dialog');
  });

  test('цепочка баз без цикла — сборка без отказа', () => {
    const build = () =>
      new UiGraphProvider({
        set: todo,
        apps: [],
        channels: [
          { name: 'radio' },
          { name: 'dialog', base: 'radio' },
          { name: 'voice', base: 'dialog' },
        ],
      });

    expect(build).not.toThrow();
  });
});

describe('UiGraphProvider: модуль из пакета', () => {
  const sceneOf = (suppliedBy?: string) => {
    const screen = UiScene.screen('talk');
    const story = UiScene.story('speak', [screen]);
    const set = UiSetDef.define({
      name: 'miniUi',
      label: 'Набор',
      description: 'Набор с модулем из пакета.',
      app: ExampleAppDef,
      modules: [
        UiModuleDef.define({
          name: 'agent',
          label: 'Агент',
          description: 'Модуль сцены.',
          screens: [screen],
          stories: [story],
          ...(suppliedBy === undefined ? {} : { suppliedBy }),
        }),
      ],
    });
    const provider = new UiGraphProvider({
      set,
      apps: [],
      channels: EXAMPLE_CHANNELS,
    });
    const arch = { ...UiScene.appOf(set, []), providers: [provider] };
    return { provider, build: () => new AppGraph(arch).build() };
  };
  const IDS = ['miniUi/agent', 'miniUi/agent/talk', 'miniUi/agent/speak'];
  const codes = (suppliedBy?: string) => {
    const { provider, build } = sceneOf(suppliedBy);
    const graph = build();
    const code = new RecordingCode();
    return IDS.map((id) => {
      const node = UiGraphSketch.nodeOf(graph, id);
      const kind = provider.docs().find((k) => k.kind === node.kind);
      return kind?.code?.(node, code);
    });
  };

  test('отметка — свойство узла модуля; без неё ключа нет', () => {
    const marked = sceneOf('dmg-ui').build().node('miniUi/agent')?.props;
    const own = sceneOf().build().node('miniUi/agent')?.props;

    expect(marked).toMatchObject({ suppliedBy: 'dmg-ui' });
    expect(Object.keys(own ?? {})).toEqual(['section']);
  });

  test('пустая отметка — граф не собран', () => {
    expect(sceneOf('').build).toThrow('at suppliedBy');
  });

  test('код модуля, экрана и сторис не ищется', () => {
    expect(codes('dmg-ui')).toEqual([undefined, undefined, undefined]);
  });

  test('без отметки пути ищутся как прежде', () => {
    for (const paths of codes()) expect(paths?.length).toBeGreaterThan(0);
  });
});
