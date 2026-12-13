import { describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { ScreenPreview } from 'dmg-ui';
import { todoWebViews } from '../../frontend/todo/web';
import { usersWebViews } from '../../frontend/users/web';
import { ExampleViews } from '../../frontend/web-kit/example-views';
import type {
  ActionModel,
  FormModel,
  RegionModel,
  ScreenBody,
  TaskRowModel,
} from '../../frontend/web-kit/region-model.types';
import {
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  MainMenuScreenDef,
  ProfileSummaryScreenDef,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
  TodoUiModuleDef,
  UserCardScreenDef,
} from '../../platform/ui';
import { exampleCodes } from '../example-codes';
import { ExamplePagesUiAppDef } from './example-pages.ui-app';
import { exampleWebViews } from './example-web-views';
import {
  exampleWorld,
  openTab,
  personOf,
  settle,
  TOKEN_ANNA,
  TOKEN_BORIS,
  taskIdOf,
} from './testing/example-world';
import { AppExampleViews } from './view/app-example-views';
import { RegionFrame } from './view/region-frame';

// Виды модулей — из реестров каналов: те же объекты, что отдаёт реестр.
const TaskListView = todoWebViews.screen(TaskListScreenDef);
const TaskCardView = todoWebViews.screen(TaskCardScreenDef);
const AssignedTasksView = todoWebViews.screen(AssignedTasksScreenDef);
const MainMenuView = todoWebViews.screen(MainMenuScreenDef);
const TaskAssignedView = todoWebViews.notification(TaskAssignedNotificationDef);
const TaskCompletedView = todoWebViews.notification(
  TaskCompletedNotificationDef,
);

// Реестры представлений на DOM — по модулю (`ExampleViews`, отказ UI-06 при
// неполноте), сборка области по `id` (`AppExampleViews`) — и то, что они
// решают о показе экранов примера: строки, выбор, формы, зона «Выполнено»,
// перетаскивание. Модели — чистые данные; вид берётся у настоящего клиента
// над сервером в памяти.

const tmp = useTempDir('example-web-views-');

const ID = {
  list: 'exampleUi/todo/taskList',
  card: 'exampleUi/todo/taskCard',
  assigned: 'exampleUi/todo/assignedTasks',
  assignedNote: 'exampleUi/todo/taskAssigned',
  completedNote: 'exampleUi/todo/taskCompleted',
  user: 'exampleUi/users/userCard',
};

/** Представления на DOM всех экранов и уведомлений модуля `todo`. */
const todoAll = [
  TaskListView,
  TaskCardView,
  AssignedTasksView,
  MainMenuView,
  TaskAssignedView,
  TaskCompletedView,
];

/** Текст броска вызова; не бросил — `undefined`. */
const failure = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
};

describe('ExampleViews — реестр модуля на DOM', () => {
  test('экран и уведомление модуля по Def — то же представление', () => {
    const views = ExampleViews.of(TodoUiModuleDef, todoAll);

    expect(views.module).toBe(TodoUiModuleDef);
    expect(views.screen(TaskListScreenDef)).toBe(TaskListView);
    expect(views.notification(TaskAssignedNotificationDef)).toBe(
      TaskAssignedView,
    );
  });

  test('экран и уведомление модуля без представления — отказ UI-06 с именами реестра, модуля и Def', () => {
    expect(
      failure(() =>
        ExampleViews.of(TodoUiModuleDef, [
          TaskListView,
          TaskCardView,
          TaskAssignedView,
        ]),
      ),
    ).toBe(
      'UI-06: ExampleViews модуля todo: нет представления для assignedTasks, mainMenu, taskCompleted',
    );
  });
});

describe('AppExampleViews — сборка на DOM', () => {
  test('готовая сборка примера без приложения — сборка набора учебного примера', () => {
    const views = exampleWebViews();

    expect(views.set).toBe(ExampleUiSetDef);
    expect(views.app).toBeUndefined();
  });

  test('экран по id — представление реестра модуля-хозяина', () => {
    const views = exampleWebViews();

    expect(views.screen(ID.list)).toBe(todoWebViews.screen(TaskListScreenDef));
    expect(views.screen(ID.user)).toBe(usersWebViews.screen(UserCardScreenDef));
  });

  test('неизвестный экран: screen — бросок с id, findScreen — undefined', () => {
    const views = exampleWebViews();

    expect(() => views.screen('нет/такого')).toThrow('нет/такого');
    expect(views.findScreen('нет/такого')).toBeUndefined();
  });

  test('findNotification: известное — представление, неизвестное — undefined', () => {
    const views = exampleWebViews();

    expect(views.findNotification(ID.completedNote)).toBe(
      todoWebViews.notification(TaskCompletedNotificationDef),
    );
    expect(views.findNotification('нет/такого')).toBeUndefined();
  });

  test('notification неизвестного — бросок с id', () => {
    expect(() => exampleWebViews().notification('нет/такого')).toThrow(
      'нет/такого',
    );
  });

  test('сборка приложения без реестра модуля приложения — отказ UI-06 с именем ExampleViews', () => {
    expect(
      failure(() => AppExampleViews.of(ExamplePagesUiAppDef, [todoWebViews])),
    ).toBe(
      [
        'UI-06: ExampleViews приложения examplePages: нет реестра модуля users',
        'UI-06: ExampleViews приложения examplePages: нет реестра модуля profile',
      ].join('\n'),
    );
  });
});

describe('карточка пользователя — модель тела', () => {
  test('пример active: учётная запись, строка активности и ссылки экрана из управления, без кнопок', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(UserCardScreenDef, 'active', {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
    });
    const frame = new RegionFrame();
    const model = frame.next({
      status: 'ready',
      address: view.address,
      view,
      refreshing: false,
      issues: [],
    });

    // Ссылка — из действия-ссылки `page` вида (D-UI-168): подпись из Def,
    // адрес из данных, `<a>` строит клиент; своей ссылки у представления нет.
    expect(model.body).toStrictEqual({
      kind: 'user',
      // `userId` примера `active` — владелец задач учебного набора.
      userId: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
      status: 'Учётная запись активна',
      links: [
        {
          label: 'Страница пользователя',
          href: 'https://example.org/users/1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
        },
      ],
    });
  });

  test('ссылки тела — те, что дало управление: представление само их не строит', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(UserCardScreenDef, 'active', {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
    });

    const body = exampleWebViews()
      .screen(ID.user)
      .body(view, { actions: [], forms: [], links: [], blocks: [] });

    expect(body).toMatchObject({ kind: 'user', links: [] });
  });
});

describe('«Мой профиль» — модель тела', () => {
  test('тело profile: учётная запись, её активность, разделов нет', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(ProfileSummaryScreenDef, 'active', {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
    });

    const body = exampleWebViews()
      .screen('exampleUi/profile/profileSummary')
      .body(view, { actions: [], forms: [], links: [], blocks: [] });

    expect(body).toStrictEqual({
      kind: 'profile',
      userId: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
      status: 'Учётная запись активна',
      sections: [],
    });
  });

  test('раздел другого модуля — строки показа; кнопки — только его варианты из управления', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(ProfileSummaryScreenDef, 'withSection', {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
    });
    const act = {
      name: 'sampleSection.act',
      label: 'Вариант раздела',
      enabled: true,
    };

    const body = exampleWebViews()
      .screen('exampleUi/profile/profileSummary')
      .body(view, {
        actions: [{ name: 'close', label: 'Закрыть', enabled: true }, act],
        forms: [],
        links: [],
        blocks: [],
      });

    expect(body).toMatchObject({
      kind: 'profile',
      sections: [
        {
          plug: 'sampleSection',
          lines: [
            'Раздел модуля',
            'Первая строка сведений',
            'Вторая строка сведений',
            'Вариант раздела — что сделает вариант',
          ],
          actions: [act],
          forms: [],
          links: [],
        },
      ],
    });
  });
});

describe('«Назначенные мне» — модель тела', () => {
  test('ссылки управления — в теле, рядом с отобранными действиями', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(AssignedTasksScreenDef, 'two', {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
    });
    const links = [
      { label: 'Справка', href: 'https://example.org/help' },
      { label: 'Небезопасная' },
    ];

    const body = exampleWebViews()
      .screen(ID.assigned)
      .body(view, { actions: [], forms: [], links, blocks: [] });

    expect(body).toMatchObject({ kind: 'assigned', links });
  });
});

describe('уведомления реестра — тексты', () => {
  test('«Тебе назначена задача: название»', () => {
    expect(
      exampleWebViews().notification(ID.assignedNote).text({ title: 'Хлеб' }),
    ).toBe('Тебе назначена задача: Хлеб');
  });

  test('«Поручение выполнено: название»', () => {
    expect(
      exampleWebViews().notification(ID.completedNote).text({ title: 'Хлеб' }),
    ).toBe('Поручение выполнено: Хлеб');
  });

  test('данные не по схеме — бросок, а не текст', () => {
    expect(() =>
      exampleWebViews().notification(ID.assignedNote).text({ title: 5 }),
    ).toThrow();
  });
});

/** Тело модели нужного вида; другой вид — бросок теста. */
const bodyOf = <K extends ScreenBody['kind']>(
  model: RegionModel,
  kind: K,
): Extract<ScreenBody, { kind: K }> => {
  const body = model.body;
  if (body?.kind !== kind) throw new Error(`ожидалось тело ${kind}`);
  return body as Extract<ScreenBody, { kind: K }>;
};

const action = (actions: readonly ActionModel[], name: string): ActionModel => {
  const found = actions.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`нет действия ${name}`);
  return found;
};

const form = (forms: readonly FormModel[], name: string): FormModel => {
  const found = forms.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`нет формы ${name}`);
  return found;
};

const rowOf = (rows: readonly TaskRowModel[], title: string): TaskRowModel => {
  const found = rows.find((row) => row.title === title);
  if (found === undefined) throw new Error(`нет строки ${title}`);
  return found;
};

const names = (items: readonly { name: string }[]) =>
  items.map((item) => item.name).sort();

/** Анна: «Хлеб» (выполнена) и «Молоко» (открыта), список в `main`, карточка «Молоко» в `side`. */
const listed = async () => {
  const w = exampleWorld(tmp().path);
  const a = await openTab(w, TOKEN_ANNA, 'a');
  await a.client.route('/');
  for (const title of ['Хлеб', 'Молоко']) {
    await a.client.submit('main', 'create', { title });
  }
  await a.client.submit('main', 'open', { taskId: taskIdOf(a, 'Хлеб') });
  await a.client.submit('side', 'complete', {});
  await settle(w, a);
  await a.client.submit('main', 'open', { taskId: taskIdOf(a, 'Молоко') });
  await settle(w, a);
  return { w, a, frame: new RegionFrame(), side: new RegionFrame() };
};

describe('экран «Мои задачи» — модель', () => {
  test('две задачи, одна выполнена: строки с признаками', async () => {
    const { a, frame } = await listed();

    const { rows } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(rows).toHaveLength(2);
    expect(rowOf(rows, 'Хлеб')).toMatchObject({ done: true, selected: false });
    expect(rowOf(rows, 'Молоко')).toMatchObject({
      done: false,
      selected: false,
    });
    for (const row of rows) expect(typeof row.uuid).toBe('string');
  });

  test('открытая задача выбираема и открываема; выполненная — открываема, но не выбираема', async () => {
    const { a, frame } = await listed();

    const { rows } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(rowOf(rows, 'Хлеб')).toMatchObject({
      selectable: false,
      openable: true,
    });
    expect(rowOf(rows, 'Молоко')).toMatchObject({
      selectable: true,
      openable: true,
    });
  });

  test('отметка по uuid: выбрана только отмеченная строка', async () => {
    const { a, frame } = await listed();
    const first = bodyOf(frame.next(a.client.region('main')), 'list');
    const open = rowOf(first.rows, 'Молоко');

    await a.client.local('main', 'toggle', { taskId: open.uuid });
    const { rows } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(rowOf(rows, 'Молоко').selected).toBe(true);
    expect(rowOf(rows, 'Хлеб').selected).toBe(false);
  });

  test('«Выполнить выбранные» недоступна без выбора и доступна с выбором', async () => {
    const { a, frame } = await listed();
    const before = bodyOf(frame.next(a.client.region('main')), 'list');
    const open = rowOf(before.rows, 'Молоко');

    expect(action(before.actions, 'completeSelected').enabled).toBe(false);

    await a.client.local('main', 'toggle', { taskId: open.uuid });
    const after = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(action(after.actions, 'completeSelected').enabled).toBe(true);
  });

  test('три открытые задачи: формы «Создать» и «Запланировать» отключены, enabled false, поле «Создать» остаётся', async () => {
    const w = exampleWorld(tmp().path);
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');
    for (const title of ['Хлеб', 'Молоко', 'Сыр']) {
      await a.client.submit('main', 'create', { title });
    }
    await settle(w, a);

    const { forms } = bodyOf(
      new RegionFrame().next(a.client.region('main')),
      'list',
    );

    expect(form(forms, 'create').enabled).toBe(false);
    expect(form(forms, 'create').available).toBe(false);
    expect(form(forms, 'create').fields).toHaveLength(1);
    expect(form(forms, 'plan')).toMatchObject({
      enabled: false,
      available: false,
      reason: 'Слишком много открытых задач',
    });
  });

  test('действия без полей — кнопки; открытие и отметка — жесты строк, в кнопки и формы не идут', async () => {
    const { a, frame } = await listed();

    const body = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(names(body.actions)).toEqual([
      'close',
      'completeSelected',
      'next',
      'prev',
    ]);
    expect([...names(body.forms)].sort()).toEqual(['create', 'jumpTo', 'plan']);
  });

  test('пара «Открыть» и «✅ Выполнить»: у строки кнопка «✅ Выполнить» своей строки из блока, открытие — жест строки; отдельного блока и формы выбора нет', async () => {
    const { a, frame } = await listed();

    const body = bodyOf(frame.next(a.client.region('main')), 'list');

    for (const title of ['Хлеб', 'Молоко']) {
      const row = rowOf(body.rows, title);
      expect(row.buttons).toStrictEqual([
        {
          action: 'complete',
          label: '✅ Выполнить',
          key: row.uuid,
          input: { taskId: row.uuid },
          enabled: true,
        },
      ]);
      expect(row.openable).toBe(true);
    }
    expect(body.blocks).toEqual([]);
    expect(names(body.forms)).not.toContain('complete');
  });

  test('пустой список: кнопок строк нет, блока нет — «✅ Выполнить» отключено видом, но строк нет', async () => {
    const w = exampleWorld(tmp().path);
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');

    const body = bodyOf(
      new RegionFrame().next(a.client.region('main')),
      'list',
    );

    expect(body.blocks).toEqual([]);
    expect(names(body.forms)).not.toContain('complete');
  });

  test('форма «Создать»: поле «title» с начальным значением «Новая задача»', async () => {
    const { a, frame } = await listed();

    const { forms } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(form(forms, 'create').enabled).toBe(true);
    expect(form(forms, 'create').fields).toHaveLength(1);
    expect(form(forms, 'create').fields[0]).toMatchObject({
      name: 'title',
      value: 'Новая задача',
      optional: false,
      widget: 'text',
      issues: [],
    });
  });

  test('«Дальше» и «Назад» — по наличию страниц', async () => {
    const { w, a, frame } = await listed();
    await a.client.submit('main', 'create', { title: 'Сыр' });
    await settle(w, a);
    const first = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(action(first.actions, 'next').enabled).toBe(true);
    expect(action(first.actions, 'prev').enabled).toBe(false);

    await a.client.submit('main', 'next', {});
    const second = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(action(second.actions, 'next').enabled).toBe(false);
    expect(action(second.actions, 'prev').enabled).toBe(true);
  });

  test('пустой список — «Задач пока нет.» и ни одной строки', async () => {
    const w = exampleWorld(tmp().path);
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/');

    const body = bodyOf(
      new RegionFrame().next(a.client.region('main')),
      'list',
    );

    expect(body.rows).toEqual([]);
    expect(body.empty).toBe('Задач пока нет.');
  });

  test('непустой список — текста «пусто» нет', async () => {
    const { a, frame } = await listed();

    expect(
      bodyOf(frame.next(a.client.region('main')), 'list').empty,
    ).toBeUndefined();
  });
});

describe('экран «Задача» — модель', () => {
  test('открытая: «Выполнить» доступно, зона «Выполнено» ждёт, задачу можно тащить', async () => {
    const { a, side } = await listed();

    const model = side.next(a.client.region('side'));
    const card = bodyOf(model, 'card');

    expect(model.title).toBe('Задача');
    expect(card).toMatchObject({
      title: 'Молоко',
      done: false,
      draggable: true,
      zone: 'waiting',
      dropEnabled: true,
    });
    expect(typeof card.uuid).toBe('string');
    expect(action(card.actions, 'complete').enabled).toBe(true);
    expect(action(card.actions, 'back').enabled).toBe(true);
  });

  test('выполненная: «Выполнить» недоступно, зона приняла, тащить нельзя', async () => {
    const { a, side } = await listed();
    await a.client.submit('side', 'complete', {});

    const card = bodyOf(side.next(a.client.region('side')), 'card');

    expect(card).toMatchObject({
      title: 'Молоко',
      done: true,
      draggable: false,
      zone: 'accepted',
      dropEnabled: false,
    });
    expect(action(card.actions, 'complete').enabled).toBe(false);
  });

  test('формы карточки — «Назначить», «Править» и «Напомнить»; в «Назначить» поле «assigneeId» — выбор человека', async () => {
    const { a, side } = await listed();

    const { forms } = bodyOf(side.next(a.client.region('side')), 'card');

    expect([...names(forms)].sort()).toEqual(['assign', 'edit', 'remind']);
    expect(form(forms, 'assign').fields[0]).toMatchObject({
      name: 'assigneeId',
      widget: 'person',
      optional: false,
      value: '',
    });
  });

  test('форма «Напомнить»: «Срочно» — радио «Да»/«Нет» без отметки, «Когда» — дата с подсказкой и примером', async () => {
    const { a, side } = await listed();

    const { forms } = bodyOf(side.next(a.client.region('side')), 'card');
    const remind = form(forms, 'remind');

    // Поля формы вводимы (доступна), но «Напомнить» неготова: нет ни галочки, ни даты.
    expect(remind).toMatchObject({
      label: 'Напомнить',
      available: true,
      enabled: false,
    });
    expect(remind.fields).toHaveLength(2);
    expect(remind.fields[0]).toMatchObject({
      name: 'urgent',
      label: 'Срочно',
      widget: 'radio',
      optional: false,
      choices: [
        { value: true, label: 'Да', chosen: false },
        { value: false, label: 'Нет', chosen: false },
      ],
      help: 'Срочное напоминание придёт сразу',
    });
    expect(remind.fields[1]).toMatchObject({
      name: 'remindOn',
      label: 'Когда',
      widget: 'date',
      optional: false,
      value: '',
      help: 'День напоминания; Пример: 2026-12-31',
    });
  });

  test('выполненная задача: «Напомнить» отключена с причиной «Задача уже выполнена»', async () => {
    const { a, side } = await listed();
    await a.client.submit('side', 'complete', {});

    const card = bodyOf(side.next(a.client.region('side')), 'card');

    expect(form(card.forms, 'remind')).toMatchObject({
      enabled: false,
      reason: 'Задача уже выполнена',
    });
    expect(action(card.actions, 'complete')).toMatchObject({
      enabled: false,
      reason: 'Задача уже выполнена',
    });
  });
});

describe('экран «Назначенные мне» — модель', () => {
  test('пусто — «Поручений нет.»', async () => {
    const w = exampleWorld(tmp().path);
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/assigned');

    const model = new RegionFrame().next(b.client.region('main'));
    const body = bodyOf(model, 'assigned');

    expect(model.title).toBe('Назначенные мне');
    expect(body.rows).toEqual([]);
    expect(body.empty).toBe('Поручений нет.');
  });

  test('назначенная открытая задача — строка с галочкой: выбираема, не открываема, не отмечена', async () => {
    const { w, a } = await listed();
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/assigned');
    await a.client.submit('side', 'assign', {
      assigneeId: personOf('boris').uuid,
    });
    await settle(w, a, b);

    const body = bodyOf(
      new RegionFrame().next(b.client.region('main')),
      'assigned',
    );

    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({
      title: 'Молоко',
      done: false,
      selected: false,
      selectable: true,
      openable: false,
    });
    expect(body.empty).toBeUndefined();
  });
});

/** Названия действий тела, если у вида тела есть управление; иначе пусто. */
const actionNamesOf = (model: RegionModel): string[] =>
  model.body !== undefined && 'actions' in model.body
    ? names(model.body.actions)
    : [];

describe('экран «Начать работу» — модель', () => {
  test('меню: у тела — действия «tasks» и «assigned», чтобы запускаемый пример вёл по экранам', async () => {
    const w = exampleWorld(tmp().path);
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/menu');

    const model = new RegionFrame().next(a.client.region('main'));

    expect(model.body?.kind).toBe('menu');
    expect(actionNamesOf(model)).toContain('tasks');
    expect(actionNamesOf(model)).toContain('assigned');
  });
});

describe('экран «Назначенные мне» — действия тела', () => {
  test('у тела — действия «openAssignee», «close» и «completeSelected»', async () => {
    const { w, a } = await listed();
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/assigned');
    await a.client.submit('side', 'assign', {
      assigneeId: personOf('boris').uuid,
    });
    await settle(w, a, b);

    const model = new RegionFrame().next(b.client.region('main'));

    expect(model.body?.kind).toBe('assigned');
    expect(actionNamesOf(model)).toContain('openAssignee');
    expect(actionNamesOf(model)).toContain('close');
    expect(actionNamesOf(model)).toContain('completeSelected');
  });

  test('до отметки «Выполнить выбранные» отключена с причиной «Отметь открытые задачи»', async () => {
    const { w, a } = await listed();
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/assigned');
    await a.client.submit('side', 'assign', {
      assigneeId: personOf('boris').uuid,
    });
    await settle(w, a, b);

    const { actions } = bodyOf(
      new RegionFrame().next(b.client.region('main')),
      'assigned',
    );

    expect(action(actions, 'completeSelected')).toMatchObject({
      enabled: false,
      reason: 'Отметь открытые задачи',
    });
  });
});

/** Анна с открытой задачей «Хлеб» и вкладка Анны, на которой «Назначенные мне» открыты в `region`. */
const selfAssigned = async (region: 'main' | 'modal') => {
  const w = exampleWorld(tmp().path);
  const a = await openTab(w, TOKEN_ANNA, 'a');
  await a.client.route('/');
  await a.client.submit('main', 'create', { title: 'Хлеб' });
  await a.client.submit('main', 'open', { taskId: taskIdOf(a, 'Хлеб') });
  await a.client.submit('side', 'assign', {
    assigneeId: personOf('anna').uuid,
  });
  await settle(w, a);
  if (region === 'main') {
    const other = await openTab(w, TOKEN_ANNA, 'a2');
    await other.client.route('/assigned');
    await settle(w, a, other);
    return { w, a, tab: other, frame: new RegionFrame() };
  }
  await a.client.openLink({
    screen: 'exampleUi/todo/assignedTasks',
    params: {},
  });
  await settle(w, a);
  return { w, a, tab: a, frame: new RegionFrame() };
};

describe.each(['main', 'modal'] as const)(
  'экран «Назначенные мне» в области %s — выбор и выполнение своих поручений',
  (region) => {
    test('у Анны с задачей, назначенной себе: строка выбираема, до отметки действие серое с причиной', async () => {
      const { tab, frame } = await selfAssigned(region);

      const body = bodyOf(frame.next(tab.client.region(region)), 'assigned');

      expect(rowOf(body.rows, 'Хлеб')).toMatchObject({
        selected: false,
        selectable: true,
        openable: false,
      });
      expect(action(body.actions, 'completeSelected')).toMatchObject({
        enabled: false,
        reason: 'Отметь открытые задачи',
      });
    });

    test('отметка включает «Выполнить выбранные»: строка отмечена, причины нет', async () => {
      const { tab, frame } = await selfAssigned(region);

      await tab.client.local(region, 'toggle', {
        taskId: taskIdOf(tab, 'Хлеб', region),
      });
      const body = bodyOf(frame.next(tab.client.region(region)), 'assigned');

      expect(rowOf(body.rows, 'Хлеб').selected).toBe(true);
      expect(action(body.actions, 'completeSelected').enabled).toBe(true);
      expect(action(body.actions, 'completeSelected')).not.toHaveProperty(
        'reason',
      );
    });

    test('подтверждение выполняет: запрос подтверждения, затем строка «выполнена» и уже не выбираема', async () => {
      const { w, a, tab, frame } = await selfAssigned(region);
      await tab.client.local(region, 'toggle', {
        taskId: taskIdOf(tab, 'Хлеб', region),
      });

      await tab.client.submit(region, 'completeSelected', {});
      const asked = frame.next(tab.client.region(region));
      await tab.client.confirm(region);
      await settle(w, a, tab);
      const body = bodyOf(frame.next(tab.client.region(region)), 'assigned');

      expect(asked.confirm).toBeDefined();
      expect(rowOf(bodyOf(asked, 'assigned').rows, 'Хлеб').selected).toBe(true);
      expect(rowOf(body.rows, 'Хлеб')).toMatchObject({
        done: true,
        selectable: false,
      });
    });
  },
);

describe('экран «Назначенные мне» — чужое поручение', () => {
  /** Борис создал «Сыр» и назначил Анне; «Назначенные мне» Анны в основной области. */
  const foreign = async () => {
    const w = exampleWorld(tmp().path);
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/');
    await b.client.submit('main', 'create', { title: 'Сыр' });
    await b.client.submit('main', 'open', { taskId: taskIdOf(b, 'Сыр') });
    await b.client.submit('side', 'assign', {
      assigneeId: personOf('anna').uuid,
    });
    const a = await openTab(w, TOKEN_ANNA, 'a');
    await a.client.route('/assigned');
    await settle(w, a, b);
    return { a, frame: new RegionFrame() };
  };

  test('до отметки действие серое с причиной; после отметки чужого поручения «Выполнить выбранные» скрыто', async () => {
    const { a, frame } = await foreign();

    const before = bodyOf(frame.next(a.client.region('main')), 'assigned');
    await a.client.local('main', 'toggle', { taskId: taskIdOf(a, 'Сыр') });
    const after = bodyOf(frame.next(a.client.region('main')), 'assigned');

    expect(rowOf(before.rows, 'Сыр').selectable).toBe(true);
    expect(action(before.actions, 'completeSelected').enabled).toBe(false);
    expect(rowOf(after.rows, 'Сыр').selected).toBe(true);
    expect(names(after.actions)).not.toContain('completeSelected');
  });
});

describe('экран «Мои задачи» — причины отключённых действий', () => {
  test('«Выполнить выбранные» без выбора — серая с причиной вида', async () => {
    const { a, frame } = await listed();

    const { actions } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(action(actions, 'completeSelected')).toMatchObject({
      enabled: false,
      reason: 'Отметь открытые задачи',
    });
  });

  test('после отметки «Выполнить выбранные» доступна и без причины; «Закрыть» — без причины', async () => {
    const { a, frame } = await listed();
    const first = bodyOf(frame.next(a.client.region('main')), 'list');
    await a.client.local('main', 'toggle', {
      taskId: rowOf(first.rows, 'Молоко').uuid,
    });

    const { actions } = bodyOf(frame.next(a.client.region('main')), 'list');

    expect(action(actions, 'completeSelected').enabled).toBe(true);
    expect(action(actions, 'completeSelected')).not.toHaveProperty('reason');
    expect(action(actions, 'close')).not.toHaveProperty('reason');
  });
});
